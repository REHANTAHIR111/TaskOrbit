<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SlotSetting extends Model
{
    protected $table = 'slot_setting';
    protected $guarded = [];

    public function getUnavailablePeriodsAttribute(): array
    {
        if (!$this->relationLoaded('accountAbsence')) {
            $this->setRelation('accountAbsence', \App\Services\AccountAbsence::periods((int) $this->user_id));
        }
        return $this->getRelation('accountAbsence');
    }

    public function holidays() {
        return $this->hasMany(Holiday::class, 'setting_id', 'id');
    }
}
