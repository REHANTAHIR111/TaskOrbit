<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('task_followers', function (Blueprint $table) {
            $table->string('digest_mode', 12)->default('instant');
        });
    }

    public function down(): void
    {
        Schema::table('task_followers', function (Blueprint $table) {
            $table->dropColumn('digest_mode');
        });
    }
};
