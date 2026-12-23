<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class AppController extends Controller
{
    public function index(Request $request)
    {
        if ($request->getPathInfo() === '/' && ! $request->user()) {
            return view('landing');
        }

        return view('app');
    }
}
