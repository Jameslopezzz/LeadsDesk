<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Working-day SLA arithmetic (server-side port of the original sla.js). Times are seconds. */
final class Sla
{
    private static function tz(): \DateTimeZone
    {
        return new \DateTimeZone(date_default_timezone_get());
    }

    public static function parse(string $iso): \DateTimeImmutable
    {
        return (new \DateTimeImmutable($iso))->setTimezone(self::tz());
    }

    private static function isWorkingDay(array $policy, \DateTimeImmutable $d): bool
    {
        return in_array((int) $d->format('w'), array_map('intval', $policy['days'] ?? []), true)
            && !in_array($d->format('Y-m-d'), $policy['holidays'] ?? [], true);
    }

    private static function eligible(\DateTimeImmutable $a, \DateTimeImmutable $b, array $policy): int
    {
        $sum = 0;
        $d = $a;
        while ($d < $b) {
            $next = $d->setTime(0, 0, 0)->modify('+1 day');
            $stop = $next < $b ? $next : $b;
            if (self::isWorkingDay($policy, $d)) {
                $sum += $stop->getTimestamp() - $d->getTimestamp();
            }
            $d = $stop;
        }
        return $sum;
    }

    /** The moment `$n` working days after `$from` (same time of day). Used for the end of an "On Hold" duration. */
    public static function addWorkingDays(\DateTimeImmutable $from, int $n, array $policy): \DateTimeImmutable
    {
        $d = $from;
        $left = $n;
        for ($guard = 0; $left > 0 && $guard < 3660; $guard++) {
            $d = $d->modify('+1 day');
            if (self::isWorkingDay($policy, $d)) {
                $left--;
            }
        }
        return $d;
    }

    /** Seconds left on the SLA (negative = overdue) or null when the SLA has not started. */
    public static function remaining(array $t, \DateTimeImmutable $now): ?int
    {
        if (empty($t['start']) || empty($t['target'])) {
            return null;
        }
        $start = self::parse($t['start']);
        $end = !empty($t['closed']) ? self::parse($t['closed']) : $now;
        $used = self::eligible($start, $end, $t['policy']);
        foreach ($t['holds'] as $h) {
            $a = max(self::parse($h['start']), $start);
            $hEnd = !empty($h['end']) ? self::parse($h['end']) : $end;
            /* A hold has a fixed duration: once it runs out the SLA clock continues, even before anyone touches the request. */
            if (!empty($h['until'])) {
                $until = self::parse($h['until']);
                if ($until < $hEnd) {
                    $hEnd = $until;
                }
            }
            $b = min($hEnd, $end);
            if ($b > $a) {
                $used -= self::eligible($a, $b, $t['policy']);
            }
        }
        return (int) $t['target'] * 86400 - $used;
    }
}
