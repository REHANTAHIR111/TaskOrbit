@extends('emails.layout')
@section('content')
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;letter-spacing:-.5px">{{ $title }}</h1>
<p style="font-size:15px;line-height:1.7;color:#53687b">There’s a new update on work you can access in TaskOrbit.</p>
@if($feedback)<p style="padding:16px 19px;border-left:3px solid #2588bd;background:#f2f8fc;font-size:14px;line-height:1.7;white-space:pre-line">{{ $feedback }}</p>@endif
<p style="margin:26px 0"><a href="{{ $url }}" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#277faf;color:#fff;text-decoration:none;font-size:14px;font-weight:700">View task update</a></p>
@endsection
