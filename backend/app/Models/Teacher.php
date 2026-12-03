<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Teacher extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    /**
     * The name printed on schedules: first name + middle initial + last name, made by the code and
     * never typed (beneficiary review, Nov 21, 2026: no separate "name on printed forms").
     */
    /**
     * A teacher already on the list who is likely the same person (Dec 3, 2026): the same last name and
     * suffix, and first names that match or where one is only the initial of the other ("J." and "Jeiel");
     * a middle name counts only when both have one. Letter case, spaces and dots are ignored.
     */
    public static function likelySame(?string $first, ?string $middle, ?string $last, ?string $suffix = null, ?int $exceptId = null): ?self
    {
        $plain = fn (?string $name) => mb_strtolower(trim(str_replace('.', ' ', (string) $name)));
        $fits = function (string $a, string $b): bool {
            if ($a === '' || $b === '' || $a === $b) {
                return true;
            }
            // One is only an initial (one letter, maybe more initials like "j m").
            $initials = fn (string $name) => (bool) preg_match('/^(\p{L}\s*)+$/u', $name) && mb_strlen(str_replace(' ', '', $name)) <= 2;
            [$short, $long] = mb_strlen($a) <= mb_strlen($b) ? [$a, $b] : [$b, $a];

            return $initials($short) && mb_substr($long, 0, 1) === mb_substr($short, 0, 1);
        };
        $firstName = $plain($first);
        if ($firstName === '' || $plain($last) === '') {
            return null;
        }

        return self::query()
            ->whereRaw('LOWER(TRIM(last_name)) = ?', [$plain($last)])
            ->when($exceptId, fn ($query, $id) => $query->whereKeyNot($id))
            ->get()
            ->first(fn (self $teacher) => $plain($teacher->suffix) === $plain($suffix)
                && $fits($plain($teacher->first_name), $firstName)
                && $plain($teacher->first_name) !== '' && $fits($plain($teacher->middle_name), $plain($middle)));
    }

    public function printedName(): string
    {
        $middleInitial = $this->middle_name ? mb_substr($this->middle_name, 0, 1).'. ' : '';

        return "{$this->first_name} {$middleInitial}{$this->last_name}";
    }
}
