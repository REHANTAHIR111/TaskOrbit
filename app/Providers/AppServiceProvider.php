<?php

namespace App\Providers;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        \App\Models\Task::observe(\App\Observers\TaskActivityObserver::class);
        $resetUrl = static function (User $user, string $token): string {
            $frontendUrl = rtrim(config('app.frontend_base_url', config('app.url')), '/');
            $query = http_build_query([
                'token' => $token,
                'email' => $user->getEmailForPasswordReset(),
            ]);

            return $frontendUrl . '/auth/reset-password?' . $query;
        };

        ResetPassword::createUrlUsing($resetUrl);

        // Use a dedicated Blade email instead of the framework Markdown template.
        ResetPassword::toMailUsing(function (User $user, string $token) use ($resetUrl): MailMessage {
            return (new MailMessage)
                ->subject('Reset your TaskOrbit password')
                ->view('emails.password-reset', [
                    'resetUrl' => $resetUrl($user, $token),
                    'user' => $user,
                    'expireMinutes' => (int) config(
                        'auth.passwords.' . config('auth.defaults.passwords') . '.expire',
                        60
                    ),
                ]);
        });
    }
}
