<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\Schema;

class Task extends Model
{
    use SoftDeletes;

    protected $table = 'task';
    protected $guarded = [];

    protected $dates = ['deleted_at'];
    protected $casts = ['completed_at' => 'datetime'];

    /** Personal views and reflow must not operate on organization assignments. */
    public function scopePersonal($query)
    {
        if (!Schema::hasTable('workspace_task_assignments')) {
            return $query;
        }

        return $query->whereNotExists(function ($subquery) {
            $subquery->selectRaw('1')->from('workspace_task_assignments')
                ->whereColumn('workspace_task_assignments.task_id', 'task.id');
        });
    }

    public function segments()
    {
        return $this->hasMany(TaskSegment::class, 'task_id')->orderBy('segment_date')->orderBy('sequence');
    }
}
