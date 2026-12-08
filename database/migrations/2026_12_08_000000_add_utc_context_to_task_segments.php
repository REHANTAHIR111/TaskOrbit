<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('task_segments', function (Blueprint $table) {
            $table->dateTime('starts_at_utc')->nullable();
            $table->dateTime('ends_at_utc')->nullable();
            $table->string('source_timezone', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('task_segments', function (Blueprint $table) {
            $table->dropColumn(['starts_at_utc', 'ends_at_utc', 'source_timezone']);
        });
    }
};
