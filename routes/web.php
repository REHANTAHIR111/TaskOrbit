<?php

use App\Http\Controllers\AppController;
use App\Http\Controllers\SocialAuthController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "web" middleware group. Make something great!
|
*/

Route::get('/auth/social/providers', [SocialAuthController::class, 'providers']);
Route::get('/auth/social/{provider}/redirect', [SocialAuthController::class, 'redirect'])
    ->where('provider', 'google|facebook')->middleware('throttle:20,1');
Route::get('/auth/social/{provider}/callback', [SocialAuthController::class, 'callback'])
    ->where('provider', 'google|facebook')->middleware('throttle:20,1');

Route::get('/{any}', [AppController::class, 'index'])->where('any', '.*');
