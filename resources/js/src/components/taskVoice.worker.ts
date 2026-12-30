import { env, pipeline, type Tensor } from '@huggingface/transformers';

// Only public model/runtime assets are fetched. PCM samples stay in this worker.
env.allowLocalModels = false;
env.backends.onnx.wasm!.numThreads = 1;
self.onmessage = async ({ data }: MessageEvent<{ samples: Float32Array; language: string }>) => {
    let ready = false;
    try {
        const model = data.language === 'english' ? 'Xenova/whisper-tiny' : 'Xenova/whisper-small';
        const transcribe = await pipeline('automatic-speech-recognition', model, {
            device: 'wasm',
            dtype: 'q8',
            progress_callback: event => {
                if (event.status === 'progress' && event.file.endsWith('.onnx')) {
                    self.postMessage({ progress: Math.floor(event.progress), file: event.file });
                }
            },
        });
        ready = true;
        let language = data.language;
        if (!language) {
            // This version of Transformers.js defaults to English when language is omitted.
            // Ask Whisper for the language token before requesting a transcription.
            self.postMessage({ detecting: true });
            const { input_features } = await transcribe.processor(data.samples.subarray(0, 30 * 16000));
            const [start] = transcribe.tokenizer.model.convert_tokens_to_ids(['<|startoftranscript|>']);
            const tokens = await transcribe.model.generate({
                inputs: input_features, decoder_input_ids: [start], max_new_tokens: 1, forced_decoder_ids: null,
            }) as Tensor;
            const token = transcribe.tokenizer.model.convert_ids_to_tokens([Number(tokens.data[1])])[0];
            const code = /^<\|([a-z]{2,3})\|>$/.exec(token)?.[1];
            if (!code) {
                self.postMessage({ error: 'Language unclear. Choose Urdu, Hindi or English and retry Transcribe.' });
                return;
            }
            language = code;
        }
        self.postMessage({ processing: true, language });
        const output = await transcribe(data.samples, {
            language,
            task: 'transcribe',
            chunk_length_s: 30,
            stride_length_s: 5,
        });
        const text = (Array.isArray(output) ? output[0] : output)?.text.trim();
        self.postMessage(text ? { text, language } : { error: 'No speech detected. Try a clearer recording or type the transcript.' });
    } catch {
        self.postMessage({ error: ready ? 'Could not transcribe this recording. Try a shorter clip.' : 'Could not load the local speech model. Check your connection and retry.' });
    }
};
