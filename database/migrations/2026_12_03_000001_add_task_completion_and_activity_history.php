<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('task', function (Blueprint $table) {
            $table->timestamp('completed_at')->nullable()->index();
        });

        Schema::create('task_activities', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_id')->index();
            $table->unsignedBigInteger('owner_id')->index();
            $table->unsignedBigInteger('actor_id')->index();
            $table->string('action', 40);
            $table->json('changes')->nullable();
            $table->timestamp('created_at')->index();
            $table->index(['owner_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_activities');
        Schema::table('task', function (Blueprint $table) {
            $table->dropColumn('completed_at');
        });
    }
};
