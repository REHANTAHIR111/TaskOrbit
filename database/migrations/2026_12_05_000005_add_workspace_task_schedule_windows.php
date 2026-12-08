<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('workspace_task_assignments', function (Blueprint $table) {
            $table->date('window_start_date')->nullable();
            $table->date('window_end_date')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('workspace_task_assignments', function (Blueprint $table) {
            $table->dropColumn(['window_start_date', 'window_end_date']);
        });
    }
};
