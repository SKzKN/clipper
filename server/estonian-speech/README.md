# Estonian speech server

DeepSeek doesn't support Estonian, so Estonian clips go to TalTech's open model
([whisper-large-v3-turbo-et-verbatim-2604](https://huggingface.co/TalTechNLP/whisper-large-v3-turbo-et-verbatim-2604), MIT)
on a RunPod serverless GPU. It sleeps between clips and is paid for by the second while it works or starts.

1. RunPod → Serverless → New endpoint → import this GitHub repository, branch `main`, Dockerfile path `server/estonian-speech/Dockerfile`.
2. GPU: 16 GB. Active workers 0, max workers 2, idle timeout 5 s, FlashBoot on. Allowed CUDA versions: 13.0 or newer.
3. RunPod → Settings → API keys: make a key that may only use this endpoint.
4. Supabase → Edge Functions → Secrets: `RUNPOD_API_KEY` (the key) and `RUNPOD_ESTONIAN_ENDPOINT` (the endpoint's id). Then deploy `supabase/functions/ai`.

Until step 4 is done, Estonian is transcribed by the small Whisper model in the user's browser.
RunPod may build a new version when `main` changes (its page says so) or when a GitHub release is made.
The function logs how long each request waited and worked, which is what RunPod charges for. What users pay is
`ESTONIAN_ASR_USD_PER_HOUR` (default: the same as other languages) × `SPEECH_CREDIT_MARGIN`.
