<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('workspace_invitations', function (Blueprint $table) {
            $table->unsignedBigInteger('invite_team_id')->nullable();
            $table->string('invite_email')->nullable();
        });
        Schema::table('workspace_memberships', fn (Blueprint $table) => $table->unsignedBigInteger('invite_team_id')->nullable());
    }

    public function down(): void
    {
        Schema::table('workspace_memberships', fn (Blueprint $table) => $table->dropColumn('invite_team_id'));
        Schema::table('workspace_invitations', fn (Blueprint $table) => $table->dropColumn(['invite_team_id', 'invite_email']));
    }
};
