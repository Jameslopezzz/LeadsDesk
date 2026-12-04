<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Small input validators. Every failure is a 422 with a user-readable message. */
final class Validate
{
    public static function text(mixed $v, string $label, int $max = 200, bool $required = true): string
    {
        $s = is_scalar($v) ? trim((string) $v) : '';
        if ($required && $s === '') {
            throw new ApiException(422, "$label is required");
        }
        if (mb_strlen($s) > $max) {
            throw new ApiException(422, "$label must be $max characters or fewer");
        }
        return $s;
    }

    public static function int(mixed $v, string $label, int $min, int $max): int
    {
        if (!is_numeric($v) || (int) $v != $v || (int) $v < $min || (int) $v > $max) {
            throw new ApiException(422, "$label must be a whole number from $min to $max");
        }
        return (int) $v;
    }

    public static function leadTime(mixed $v, string $label): int
    {
        return self::int($v, $label, 1, 365);
    }

    public static function url(mixed $v): string
    {
        $s = self::text($v, 'Reference URL', 500, false);
        if ($s !== '' && !preg_match('#^https?://#i', $s)) {
            throw new ApiException(422, 'Reference URL must start with http:// or https://');
        }
        return $s;
    }

    /** @return string[] */
    public static function names(mixed $v, string $label = 'Attachments'): array
    {
        if ($v === null || $v === '') {
            return [];
        }
        if (!is_array($v) || count($v) > 20) {
            throw new ApiException(422, "$label: up to 20 files");
        }
        return array_values(array_map(fn($x) => self::text($x, 'File name', 255), $v));
    }

    public static function oneOf(mixed $v, array $allowed, string $label): string
    {
        if (!is_string($v) || !in_array($v, $allowed, true)) {
            throw new ApiException(422, "Select a valid $label");
        }
        return $v;
    }

    /** @return string[] unique trimmed non-empty strings */
    public static function lines(mixed $v, string $label): array
    {
        if (!is_array($v)) {
            throw new ApiException(422, "$label must be a list");
        }
        $out = [];
        foreach ($v as $x) {
            $s = self::text($x, $label, 200, false);
            if ($s !== '' && !in_array($s, $out, true)) {
                $out[] = $s;
            }
        }
        return $out;
    }

    public static function date(string $s): bool
    {
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $s);
        return $d !== false && $d->format('Y-m-d') === $s;
    }
}
