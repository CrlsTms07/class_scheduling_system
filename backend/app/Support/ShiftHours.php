<?php

namespace App\Support;

/**
 * The hours a session may use (team decisions, Nov 22 and Nov 25, 2026): Junior High AM 6:00 AM to
 * 12:20 PM (Nov 26, 2026) and PM 12:20 PM to 6:30 PM; Senior High AM 6:00 AM to 3:00 PM and PM 12:00 PM to 7:30 PM.
 * Kept in config/school.php ('shift_hours'), so the school can change them without code. A session
 * that is not listed there (the Senior High Mid-Day Session) has no limit.
 */
class ShiftHours
{
    private const NAMES = ['AM' => 'AM session', 'PM' => 'PM session', 'WHOLE_DAY' => 'AM & PM sessions', 'PART_TIME' => 'Mid-Day Session'];

    /**
     * @return array{from: string|null, to: string|null, name: string}|null
     */
    public static function window(string $level, string $shift): ?array
    {
        $window = config("school.shift_hours.{$level}.{$shift}");
        if (! is_array($window)) {
            return null;
        }

        return [
            'from' => $window['from'] ?? null,
            'to' => $window['to'] ?? null,
            'name' => self::NAMES[$shift] ?? $shift,
        ];
    }

    /**
     * The time Senior High face-to-face classes end by in this session, or null (no limit).
     */
    public static function faceToFaceUntil(string $level, string $shift): ?string
    {
        return $level === 'SHS' ? (config("school.shs_face_to_face_until.{$shift}") ?: null) : null;
    }

    /**
     * Why a face-to-face period from $start to $end runs past that time, or null. Breaks and the
     * asynchronous session come after it, so they are not checked here.
     */
    public static function faceToFaceProblem(string $level, string $shift, string $end): ?string
    {
        $until = self::faceToFaceUntil($level, $shift);
        if ($until === null || substr($end, 0, 5) <= $until) {
            return null;
        }

        return 'Face-to-face classes of the '.(self::NAMES[$shift] ?? $shift).' end by '.ScheduleFormat::time($until).', then come the BREAK and the asynchronous session, so a period cannot end at '.ScheduleFormat::time(substr($end, 0, 5)).'.';
    }

    /**
     * Why a row from $start to $end does not fit the shift, in plain words, or null.
     */
    public static function problem(string $level, string $shift, string $start, string $end): ?string
    {
        $window = self::window($level, $shift);
        if ($window === null) {
            return null;
        }
        $start = substr($start, 0, 5);
        $end = substr($end, 0, 5);

        if ($window['from'] !== null && $start < $window['from']) {
            return 'The '.$window['name'].' starts at '.ScheduleFormat::time($window['from']).', so a row cannot start at '.ScheduleFormat::time($start).'.';
        }
        if ($window['to'] !== null && $end > $window['to']) {
            return 'The '.$window['name'].' ends at '.ScheduleFormat::time($window['to']).', so a row cannot end at '.ScheduleFormat::time($end).'.';
        }

        return null;
    }
}
