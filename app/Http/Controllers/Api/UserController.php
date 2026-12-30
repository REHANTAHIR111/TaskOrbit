<?php

namespace App\Http\Controllers\Api;
use App\Http\Controllers\Controller;
use App\Support\PhoneNumber;
use App\Services\UserHistoryService;
use Illuminate\Http\Request;
use Hash;
use App\Models\User;
use App\Models\PasswordResetToken;
use App\Models\CompanyLanguages;
use App\Models\Company;
use App\Models\PersonalAccessToken;
use App\Models\Language;
use App\Models\CompanyAnalytics;
use Mail;
use Carbon\Carbon;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Password;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Log;
class UserController extends Controller
{

    public function register(Request $request)
    {
        $phone = PhoneNumber::normalize($request->input('phone_number'));
            $validator = Validator::make($request->all(),
            [
                'first_name'=>'required|string|max:255',
                'last_name'=>'required|string|max:255',
                'phone_number' => ['required', 'string', 'max:40', function ($attribute, $value, $fail) use ($phone) {
                    if ($phone === null) {
                        $fail('Enter a valid mobile number with a supported country calling code.');
                    }
                }],
                'email'=>'required|email|unique:users',
                'password'=>'required|string|min:6'
            ]
        );

        if ($validator->fails()) {
            return response()->json($validator->errors(), 422);
        }

        $user = User::create([
            'first_name' => $request->first_name,
            'last_name' => $request->last_name,
            'phone_number' => $phone,
            'email' => $request->email,
            'password' => Hash::make($request->password),
        ]);

        return response()->json([
            'status' => 'success',
        ]);

    }

    public function updatePhone(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'password' => ['required', 'string'],
            'phone_number' => ['required', 'string', 'max:40'],
        ]);

        $user = User::where('email', $data['email'])->first();
        if (!$user || !Hash::check(trim($data['password']), $user->password)) {
            return response()->json(['success' => false, 'message' => 'Could not confirm your account password.'], 422);
        }

        $phone = PhoneNumber::normalize($data['phone_number']);
        if ($phone === null) {
            return response()->json([
                'success' => false,
                'errors' => ['phone_number' => ['Enter a valid mobile number with a supported country calling code.']],
            ], 422);
        }

        $user->phone_number = $phone;
        $user->save();

        return response()->json(['success' => true, 'phone_number' => $phone]);
    }

    public function login(Request $request)
    {
        $request->validate([
            'email' => 'required|email|exists:users,email',
            'password' => 'required',
        ]);
        $password = $request->password;

        $user = User::where('email', $request->email)->first();
        
        if (!$user || !Hash::check(trim($password), $user->password)) {
            return response()->json([
                'success' => false,
                'message' => 'Invalid credentials',
            ], 200);
        }
        \Illuminate\Support\Facades\Auth::login($user);
        $request->session()->regenerate();
        $userData = [
            'id' => $user->id,
            'name' => "{$user->first_name} {$user->last_name}",
            'email' => $user->email,
            'phone_number' => $user->phone_number,
        ];

       
        return response()->json([
            'success' => true,
            'user_data' => $userData,
            'message' => 'You Are Successfully Logged In!',
        ]);
    }

    public function logout(Request $request)
    {
        \Illuminate\Support\Facades\Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();
        return response()->json(['success' => true]);
    }

    public function session(Request $request)
    {
        $user = $request->user();
        if (!$user) return response()->json(['success' => false, 'message' => 'Please sign in.'], 401);
        return response()->json(['success' => true, 'user_data' => [
            'id' => $user->id,
            'name' => trim($user->first_name.' '.$user->last_name),
            'email' => $user->email,
            'phone_number' => $user->phone_number,
            'avatar_url' => $user->avatar_url ?: null,
        ]])->header('Cache-Control', 'no-store, private');
    }

    public function updatePhoto(Request $request)
    {
        abort_unless(Schema::hasColumn('users', 'avatar_url'), 503, 'Profile photos are not enabled on this installation.');
        $data = $request->validate([
            'action' => 'required|in:replace,remove',
            'photo' => 'required_if:action,replace|prohibited_if:action,remove|file|image|mimes:jpg,jpeg,png,webp|max:2048|dimensions:max_width=4096,max_height=4096',
            'expected_photo' => 'nullable|string|max:512',
        ]);
        $id = (int) $request->user()->id;
        $prefix = "account/profile/photo/$id/";
        $next = '';
        if ($data['action'] === 'replace') {
            $image = $data['photo'];
            $next = $prefix.bin2hex(random_bytes(16)).'.'.$image->extension();
            abort_unless($image->storeAs(dirname($next), basename($next), 'local'), 500, 'Unable to store photo.');
        }
        try {
            $previous = DB::transaction(function () use ($id, $next, $data) {
                $user = User::whereKey($id)->lockForUpdate()->firstOrFail();
                $previous = (string) $user->avatar_url;
                abort_if($previous !== ($data['expected_photo'] ?? ''), 409, 'Your photo changed. Reload and try again.');
                $user->avatar_url = $next;
                $user->saveOrFail();
                return $previous;
            });
        } catch (\Throwable $failure) {
            if ($next !== '') Storage::disk('local')->delete($next);
            throw $failure;
        }
        if (str_starts_with($previous, $prefix) && preg_match('/^[a-f0-9]{32}\.(jpg|png|webp)$/D', substr($previous, strlen($prefix)))) {
            Storage::disk('local')->delete($previous);
        }
        return response()->json(['success' => true, 'avatar_url' => $next ?: null]);
    }

    public function photo(Request $request, int $owner, string $file)
    {
        $actor = (int) $request->user()->id;
        if ($actor !== $owner) {
            $shared = DB::table('workspace_memberships as mine')
                ->join('workspace_memberships as other', 'mine.workspace_id', '=', 'other.workspace_id')
                ->where('mine.user_id', $actor)->where('other.user_id', $owner)
                ->where('mine.status', 'active')->where('other.status', 'active')->exists();
            abort_unless($shared, 404);
        }
        $path = "account/profile/photo/$owner/$file";
        abort_unless(User::whereKey($owner)->value('avatar_url') === $path && Storage::disk('local')->exists($path), 404);
        return Storage::disk('local')->response($path, null, ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']);
    }


    public function sendPasswordResetLink(Request $request)
    {
        $request->validate([
            'email' => 'required|email',
        ]);

        try {
            $status = Password::sendResetLink($request->only('email'));

            // Keep the public response generic to avoid disclosing account existence.
            if ($status === Password::RESET_LINK_SENT || $status === Password::INVALID_USER) {
                if ($status === Password::INVALID_USER) {
                    Log::notice('Password reset requested for an email without a matching account.');
                }

                return response()->json([
                    'success' => true,
                    'message' => 'If an account exists for that email, a password reset link will be sent shortly.',
                ]);
            }

            Log::warning('Password reset broker did not send a reset link.', [
                'status' => $status,
            ]);

            return response()->json([
                'success' => false,
                'message' => 'We could not send a reset link right now. Please try again later.',
            ], 503);
        } catch (\Throwable $exception) {
            // Log the exception type for diagnosis without exposing mail credentials or reset data.
            Log::error('Password reset email delivery failed.', [
                'exception' => get_class($exception),
                'message' => $exception->getMessage(),
                'previous_exception' => $exception->getPrevious()
                    ? get_class($exception->getPrevious())
                    : null,
                'previous_message' => $exception->getPrevious()?->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'We could not send a reset link right now. Please try again later.',
            ], 503);
        }
    }
    public function resetPassword(Request $request)
    {
        $request->validate([
            'token' => 'required|string',
            'email' => 'required|email',
            'password' => [
                'required',
                'confirmed',
                'string',
                'min:6',
                'max:16',
                'regex:/^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&])[A-Za-z\\d@$!%*?&]{6,16}$/',
            ],
        ]);

        $status = Password::reset(
            $request->only('email', 'password', 'password_confirmation', 'token'),
            function (User $user, string $password) {
                $user->forceFill(['password' => Hash::make($password)]);
                if (array_key_exists($user->getRememberTokenName(), $user->getAttributes())) {
                    $user->setRememberToken(Str::random(60));
                }
                $user->save();

                event(new PasswordReset($user));
            }
        );

        if ($status === Password::PASSWORD_RESET) {
            return response()->json([
                'success' => true,
                'message' => 'Your password has been updated. You can now sign in.',
            ]);
        }

        return response()->json([
            'success' => false,
            'message' => 'This password reset link is invalid or has expired. Request a new link and try again.',
        ], 422);
    }

    public function customLogout(Request $request)
    {
        $userId = $request->user_id;
        $tokenId = $request->token_id;
        $user = User::where('id', $userId)->first();

        if (!$user) {
            return response()->json([
                'success' => false,
                'message' => 'User is not authenticated.'
            ]);
        }

        // Revoke only current token
        PersonalAccessToken::where('id', $tokenId)
                            ->where('tokenable_id', $userId)
                            ->delete();
        // Clear token and session info
        $user->update([
            'token' => null,
            'token_expiry' => null,
            'online_status' => 0,
            'notification_token' => null,
        ]);

        // Log history
        $this->userHistoryService->StoreUserHistory(
            $user->id,
            null,
            'User logged out'
        );

        return response()->json([
            'success' => true,
            'message' => 'User logged out successfully'
        ]);
    }

}
