<?php

namespace App\Support;

final class PhoneNumber
{
    public static function normalize(mixed $value): ?string
    {
        if (!is_string($value) || strlen($value) > 40) {
            return null;
        }

        $number = preg_replace('/[\s().-]/u', '', $value);
        if ($number === null) {
            return null;
        }
        if (str_starts_with($number, '00')) {
            $number = '+'.substr($number, 2);
        }

        $plans = json_decode(file_get_contents(resource_path('phone-plans.json')), true, flags: JSON_THROW_ON_ERROR);
        if (!str_starts_with($number, '+')) {
            $plan = $plans['PK'];
            $national = str_starts_with($number, $plan['trunk']) ? substr($number, strlen($plan['trunk'])) : $number;
            return self::matches($national, $plan['pattern']) ? '+'.$plan['code'].$national : null;
        }

        foreach ($plans as $plan) {
            $prefix = '+'.$plan['code'];
            if (str_starts_with($number, $prefix)) {
                $national = substr($number, strlen($prefix));
                if (self::matches($national, $plan['pattern'])) {
                    return $prefix.$national;
                }
            }
        }

        return null;
    }

    private static function matches(string $number, string $pattern): bool
    {
        return preg_match('/\A(?:'.$pattern.')\z/', $number) === 1;
    }
}
