<?php

namespace App\Services;

use App\Exceptions\ScheduleConflictException;
use App\Models\ScheduleEntry;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\TimeSlot;
use App\Models\User;
use App\Support\Curriculum;
use App\Support\ScheduleFormat;
use Illuminate\Support\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\QueryException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class ScheduleService
{
    private const EXCLUSION_VIOLATION = '23P01';

    public function __construct(
        private ConflictService $conflicts,
        private FlagService $flags,
        private AuditLogger $audit,
    ) {}

    /**
     * Places a subject in a time slot: one entry per selected day. What the section
     * already has at that time is replaced. Either every day is saved, or none.
     *
     * @param  array<int, int>  $days
     */
    public function assign(int $termId, Section $section, TimeSlot $slot, SectionSubject $loading, ?int $roomId, array $days, User $user, ?string $homeroomHour = null): void
    {
        $this->rejectUnlessEditable($termId, $section);
        [$start, $end] = $this->placeIn($slot, $loading, $section, $homeroomHour);
        $this->onceAWeekHomeroom($termId, $section, $loading, $days, $start, $end);
        $this->stopOnConflict($termId, $section, $slot, $loading->teacher_id, $roomId, $days, $loading->subject_id, $end, $start);

        try {
            DB::transaction(function () use ($termId, $section, $slot, $loading, $roomId, $days, $user, $start, $end) {
                $this->ownEntries($termId, $section, $slot, $days)->delete();

                foreach ($days as $day) {
                    ScheduleEntry::create([
                        'term_id' => $termId,
                        'section_id' => $section->id,
                        'section_subject_id' => $loading->id,
                        'teacher_id' => $loading->teacher_id,
                        'room_id' => $slot->is_async ? null : $roomId,
                        'is_async' => (bool) $slot->is_async,
                        'day_of_week' => $day,
                        'start_time' => $start,
                        'end_time' => $end,
                        'created_by' => $user->id,
                    ]);
                }
            });
        } catch (QueryException $exception) {
            if ($exception->getCode() !== self::EXCLUSION_VIOLATION) {
                throw $exception;
            }

            // Another user saved the same teacher or room after our check above.
            $this->stopOnConflict($termId, $section, $slot, $loading->teacher_id, $roomId, $days, $loading->subject_id, $end, $start);

            throw $exception;
        }
    }

    /**
     * Moves classes to another period, keeping their subject, teacher and room. An open slot
     * there gives way, but a subject does not. Either every class moves, or none.
     *
     * @param  array<int, int>  $fromDays
     * @param  array<int, int>  $toDays  the day each class of $fromDays goes to, in the same order
     */
    public function move(int $termId, Section $section, TimeSlot $from, TimeSlot $to, array $fromDays, array $toDays, User $user): void
    {
        $this->rejectUnlessEditable($termId, $section);

        $entries = ScheduleEntry::where('term_id', $termId)
            ->where('section_id', $section->id)
            ->whereIn('day_of_week', $fromDays)
            // A Homeroom class may take only the first or the last minutes of its period.
            ->where('start_time', '>=', $from->start_time)
            ->where('start_time', '<', $from->end_time)
            ->where('end_time', '<=', $from->end_time)
            ->whereNotNull('section_subject_id')
            ->get()
            ->keyBy('day_of_week');

        if ($entries->count() !== count($fromDays)) {
            throw ValidationException::withMessages(['from_days' => 'There is no class to move on one of these days.']);
        }

        $isTaken = $this->ownEntries($termId, $section, $to, $toDays)
            ->whereNotIn('id', $entries->pluck('id'))
            ->whereNotNull('section_subject_id')
            ->exists();

        if ($isTaken) {
            throw ValidationException::withMessages(['days' => 'That period already has a subject on one of these days. Clear it first.']);
        }

        $stopOnAnyConflict = function () use ($termId, $section, $from, $to, $fromDays, $toDays, $entries) {
            foreach ($fromDays as $index => $fromDay) {
                $entry = $entries[$fromDay];
                [$start, $end] = $entry->sectionSubject ? $this->placeIn($to, $entry->sectionSubject, $section, $this->hourOf($entry, $from)) : [$to->start_time, $to->end_time];
                $this->stopOnConflict($termId, $section, $to, $entry->teacher_id === null ? null : (int) $entry->teacher_id, $to->is_async || $entry->room_id === null ? null : (int) $entry->room_id, [$toDays[$index]], $entry->sectionSubject?->subject_id, $end, $start);
            }
        };

        $stopOnAnyConflict();

        try {
            DB::transaction(function () use ($termId, $section, $from, $to, $fromDays, $toDays, $entries, $user) {
                $this->ownEntries($termId, $section, $to, $toDays)
                    ->whereNotIn('id', $entries->pluck('id'))
                    ->delete();

                foreach ($fromDays as $index => $fromDay) {
                    [$start, $end] = $entries[$fromDay]->sectionSubject ? $this->placeIn($to, $entries[$fromDay]->sectionSubject, $section, $this->hourOf($entries[$fromDay], $from)) : [$to->start_time, $to->end_time];
                    $entries[$fromDay]->update([
                        'day_of_week' => $toDays[$index],
                        'start_time' => $start,
                        'end_time' => $end,
                        // Into an asynchronous period: no room. Out of one: a room is chosen after.
                        'is_async' => (bool) $to->is_async,
                        ...($to->is_async ? ['room_id' => null] : []),
                    ]);
                }

                $this->audit->log($user, 'move', 'schedule_entries', $section->id, null, [
                    'term_id' => $termId,
                    'from_slot_id' => $from->id,
                    'to_slot_id' => $to->id,
                    'from_days' => $fromDays,
                    'to_days' => $toDays,
                ]);
            });
        } catch (QueryException $exception) {
            if ($exception->getCode() !== self::EXCLUSION_VIOLATION) {
                throw $exception;
            }

            // Another user saved the same teacher or room after our check above.
            $stopOnAnyConflict();

            throw $exception;
        }
    }

    /**
     * Empties a time slot on the selected days.
     *
     * @param  array<int, int>  $days
     */
    public function clear(int $termId, Section $section, TimeSlot $slot, array $days): void
    {
        $this->rejectUnlessEditable($termId, $section);

        $this->ownEntries($termId, $section, $slot, $days)->delete();
    }

    /**
     * Starts a section's schedule over. Its teacher loading stays. A schedule waiting for the
     * Admin or already approved is never cleared: reopening it is the Admin's decision.
     *
     * @return int The number of entries removed.
     */
    public function clearAll(int $termId, Section $section, User $user): int
    {
        $status = $this->statusOf($termId, $section);

        if (! in_array($status, ['draft', 'rejected'])) {
            throw ValidationException::withMessages(['section' => "This schedule is {$status} and cannot be cleared."]);
        }

        return DB::transaction(function () use ($termId, $section, $user) {
            $count = ScheduleEntry::where('term_id', $termId)->where('section_id', $section->id)->delete();

            DB::table('schedule_flag_acknowledgements')->where('term_id', $termId)->where('section_id', $section->id)->delete();

            $this->audit->log($user, 'clear', 'schedule_entries', $section->id, null, ['term_id' => $termId, 'entries' => $count]);

            return $count;
        });
    }

    /**
     * Sends the section's draft entries to the Admin. Every flag, red or amber, must be fixed first
     * (team decision, Nov 25, 2026: no more acknowledging, so the Admin never gets a schedule with a
     * problem in it; the flags show on the plotter while the classes are placed). Open slots must be
     * filled too.
     *
     * @return int The number of entries submitted.
     */
    public function submit(int $termId, Section $section, ?string $note, User $user): int
    {
        if ($this->statusOf($termId, $section) !== 'draft') {
            throw ValidationException::withMessages(['section' => 'Only a draft schedule can be submitted.']);
        }

        $flags = collect($this->flags->forSection($section, $termId));

        if ($flags->isNotEmpty()) {
            $more = $flags->count() - 1;
            throw new HttpResponseException(response()->json([
                'message' => 'Fix every flag before submitting: '.$flags->first()['message'].($more > 0 ? " (and {$more} more)" : ''),
                'code' => 'flags_to_fix',
                'flags' => $flags->values(),
            ], 422));
        }

        return DB::transaction(function () use ($termId, $section, $note, $user) {
            $count = ScheduleEntry::where('term_id', $termId)
                ->where('section_id', $section->id)
                ->where('status', 'draft')
                ->update(['status' => 'pending']);

            $this->audit->log($user, 'submit', 'schedule_entries', $section->id, null, [
                'term_id' => $termId,
                'entries' => $count,
                'note' => $note,
            ]);

            return $count;
        });
    }

    /**
     * Brings a rejected schedule back to draft so it can be fixed. A rejected entry
     * does not hold its teacher or room, so someone else may have taken them. Those
     * entries are removed and reported instead of blocking the whole section.
     *
     * @return array<int, string> Messages for the entries that could not come back.
     */
    public function revise(int $termId, Section $section, User $user): array
    {
        if ($this->statusOf($termId, $section) !== 'rejected') {
            throw ValidationException::withMessages(['section' => 'Only a rejected schedule can be revised.']);
        }

        return DB::transaction(function () use ($termId, $section, $user) {
            $removed = [];

            $entries = ScheduleEntry::with(['sectionSubject.subject', 'activity'])
                ->where('term_id', $termId)
                ->where('section_id', $section->id)
                ->where('status', 'rejected')
                ->orderBy('day_of_week')
                ->orderBy('start_time')
                ->get();

            foreach ($entries as $entry) {
                $conflicts = $this->conflicts->findConflicts(
                    $termId, $section, (int) $entry->teacher_id, $entry->room_id === null ? null : (int) $entry->room_id,
                    [$entry->day_of_week], $entry->start_time, $entry->end_time,
                );

                if ($conflicts === []) {
                    $entry->update(['status' => 'draft']);

                    continue;
                }

                $subject = $entry->subjectName() ?? 'Open slot';
                $removed[] = "{$subject} was removed: {$conflicts[0]['message']}";
                $entry->delete();
            }

            $this->audit->log($user, 'revise', 'schedule_entries', $section->id, null, [
                'term_id' => $termId,
                'restored' => $entries->count() - count($removed),
                'removed' => $removed,
            ]);

            return $removed;
        });
    }

    /**
     * @param  array<int, int>  $days
     */
    /**
     * When a class ends in a period: at the period's end, except Homeroom Guidance in a longer
     * period, which takes only its minutes from the start (40 in Junior High, 60 in Senior High;
     * team decision, Nov 22, 2026). Like the school's class program, where HGP sits in the 6:00 – 8:00
     * block but counts 60 minutes. The bell schedule itself does not change.
     */
    /**
     * When a class starts and ends in a period: the whole period, except Homeroom Guidance in a longer
     * one, which takes only its limit (40 Junior High, 60 Senior High), at the start ("first") or the
     * end ("last") of the period (Nov 25, 2026: like the class program, HGP in the second hour of the
     * 6:00 – 8:00 block). Senior High takes the last minutes unless told, Junior High the first.
     *
     * @return array{0: string, 1: string}
     */
    public function placeIn(TimeSlot $slot, SectionSubject $loading, Section $section, ?string $hour = null): array
    {
        $end = $this->endIn($slot, $loading, $section);
        if ($end === $slot->end_time) {
            return [$slot->start_time, $slot->end_time];
        }

        $section->loadMissing('gradeLevel');
        $hour ??= $section->gradeLevel->level === 'SHS' ? 'last' : 'first';
        if ($hour === 'first') {
            return [$slot->start_time, $end];
        }

        $minutes = ScheduleFormat::minutesBetween($slot->start_time, $end);

        return [Carbon::parse($slot->end_time)->subMinutes($minutes)->format('H:i:s'), $slot->end_time];
    }

    /** Whether a class takes the first or the last minutes of its period. */
    private function hourOf(ScheduleEntry $entry, TimeSlot $slot): string
    {
        return substr((string) $entry->start_time, 0, 5) > substr((string) $slot->start_time, 0, 5) ? 'last' : 'first';
    }

    public function endIn(TimeSlot $slot, SectionSubject $loading, Section $section): string
    {
        $loading->loadMissing('subject');
        if (! $loading->subject?->isHomeroom()) {
            return $slot->end_time;
        }

        $limit = Curriculum::homeroomMinutes($section->gradeLevel->level);
        if (ScheduleFormat::minutesBetween($slot->start_time, $slot->end_time) <= $limit) {
            return $slot->end_time;
        }

        return Carbon::parse($slot->start_time)->addMinutes($limit)->format('H:i:s');
    }

    /**
     * Senior High HGP (Dec 3, 2026): once a week, on any day and time, and exactly 60 minutes. A second HGP, or
     * a time of another length, is refused with what to do. (A longer period gives HGP its first 60 minutes.)
     *
     * @param  array<int, int>  $days
     */
    private function onceAWeekHomeroom(int $termId, Section $section, SectionSubject $loading, array $days, string $start, string $end): void
    {
        $loading->loadMissing('subject');
        if ($section->gradeLevel->level !== 'SHS' || ! $loading->subject?->isHomeroom()) {
            return;
        }
        $limit = Curriculum::homeroomMinutes('SHS');
        if (count($days) > 1) {
            throw ValidationException::withMessages(['days' => 'Senior High HGP is once a week: choose one day only.']);
        }
        $from = config('school.homeroom_from.'.$section->gradeLevel->grade);
        if ($from && substr($start, 0, 5) < $from) {
            throw ValidationException::withMessages(['days' => "Grade {$section->gradeLevel->grade} HGP is not in the morning: choose a time from ".ScheduleFormat::time($from).' on.']);
        }
        if (ScheduleFormat::minutesBetween($start, $end) !== $limit) {
            throw ValidationException::withMessages(['days' => "Senior High HGP takes exactly {$limit} minutes a week. Choose a {$limit}-minute time, like 7:00 AM – 8:00 AM."]);
        }
        $other = ScheduleEntry::where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->whereHas('sectionSubject.subject', fn ($query) => $query->whereRaw("name ~* 'home\\s*room|\\mhgp\\M'"))
            // The class it replaces (the same day and time) does not count.
            ->where(fn ($query) => $query->whereNotIn('day_of_week', $days)->orWhere('start_time', '<>', $start))
            ->orderBy('day_of_week')
            ->first();
        if ($other) {
            $when = ScheduleFormat::dayName($other->day_of_week).', '.ScheduleFormat::time($other->start_time).' – '.ScheduleFormat::time($other->end_time);
            throw ValidationException::withMessages(['days' => "This section already has HGP on {$when}. Senior High HGP is once a week: edit or delete that one first."]);
        }
    }

    private function stopOnConflict(int $termId, Section $section, TimeSlot $slot, ?int $teacherId, ?int $roomId, array $days, ?int $subjectId = null, ?string $end = null, ?string $start = null): void
    {
        $conflicts = $this->conflicts->findConflicts($termId, $section, $teacherId, $roomId, $days, $start ?? $slot->start_time, $end ?? $slot->end_time);

        if ($conflicts !== []) {
            throw new ScheduleConflictException(
                $conflicts,
                $this->conflicts->suggest($termId, $section, $slot, $teacherId, $roomId, $days, $subjectId),
            );
        }
    }

    /**
     * Only a schedule still being worked on can change. Submitted and approved schedules
     * wait for the Admin, and a rejected one must be revised first.
     */
    private function rejectUnlessEditable(int $termId, Section $section): void
    {
        $status = $this->statusOf($termId, $section);

        if (! in_array($status, ['not_started', 'draft'])) {
            throw ValidationException::withMessages([
                'days' => "This schedule is {$status} and cannot be changed.",
            ]);
        }
    }

    private function statusOf(int $termId, Section $section): ?string
    {
        return DB::table('section_term_status')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->value('status');
    }

    /**
     * @param  array<int, int>  $days
     */
    private function ownEntries(int $termId, Section $section, TimeSlot $slot, array $days): Builder
    {
        return ScheduleEntry::query()
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->whereIn('day_of_week', $days)
            ->where('start_time', '<', $slot->end_time)
            ->where('end_time', '>', $slot->start_time);
    }

    /**
     * Gives the section's classes that have no room (imported before it had a home room) the room,
     * in every term still being made, except where another section uses the room at that time.
     *
     * @return array{filled: int, busy: int}
     */
    public function fillMissingRooms(Section $section, int $roomId): array
    {
        return DB::transaction(function () use ($section, $roomId) {
            $result = ['filled' => 0, 'busy' => 0];
            $entries = ScheduleEntry::where('section_id', $section->id)
                ->whereNotNull('section_subject_id')
                ->whereNull('room_id')
                ->where('is_async', false)
                ->whereIn('status', ['draft'])
                ->get();

            foreach ($entries as $entry) {
                $isBusy = ScheduleEntry::where('term_id', $entry->term_id)
                    ->where('room_id', $roomId)
                    ->where('day_of_week', $entry->day_of_week)
                    ->where('status', '<>', 'rejected')
                    ->where('start_time', '<', $entry->end_time)
                    ->where('end_time', '>', $entry->start_time)
                    ->exists();

                if ($isBusy) {
                    $result['busy']++;

                    continue;
                }

                $entry->update(['room_id' => $roomId]);
                $result['filled']++;
            }

            return $result;
        });
    }
}
