<?php

require __DIR__.'/../../vendor/autoload.php';

$resolver = new \App\Services\LocalTimeResolver();
if (count($resolver->candidates('2030-03-10', '02:30', 'America/New_York')) !== 0) throw new RuntimeException('DST gap was not detected.');
$fold = $resolver->candidates('2030-11-03', '01:30', 'America/New_York');
if (count($fold) !== 2 || $fold[1] - $fold[0] !== 3600) throw new RuntimeException('DST fold was not detected.');
if (count($resolver->candidates('2030-03-10', '10:00', 'Asia/Karachi')) !== 1) throw new RuntimeException('Ordinary local time failed.');
if ($resolver->canRepresentRange('2030-03-10', '01:30', '2030-03-10', '03:30', 'America/New_York')) throw new RuntimeException('Spring DST transition was treated as a constant-offset interval.');
if ($resolver->canRepresentRange('2030-11-03', '00:30', '2030-11-03', '02:30', 'America/New_York')) throw new RuntimeException('Autumn DST transition was treated as a constant-offset interval.');
if ($resolver->canRepresentRange('2030-11-03', '01:30', '2030-11-03', '02:30', 'America/New_York')) throw new RuntimeException('Ambiguous start time was accepted.');
if ($resolver->canRepresentRange('2030-01-01', '09:00', '2031-01-01', '09:00', 'America/New_York')) throw new RuntimeException('Multiple transitions with matching endpoint offsets were accepted.');
if (!$resolver->canRepresentRange('2030-03-10', '09:00', '2030-03-10', '10:00', 'Asia/Karachi')) throw new RuntimeException('Ordinary local range was rejected.');
echo "PASS: DST gaps, repeated hours, transition-crossing ranges, and ordinary local time.\n";
