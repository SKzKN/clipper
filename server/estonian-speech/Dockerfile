# Estonian speech-to-text server (RunPod serverless). whisper.cpp v1.9.6 with CUDA 13, and TalTech's model (MIT).
FROM ghcr.io/ggml-org/whisper.cpp:main-cuda-96ec4d9823e9d0211944172da35f9f29134af990

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir runpod==1.7.13

# the model is part of the image, so a waking server has nothing to download
RUN curl -fsSL -o /model.bin https://huggingface.co/TalTechNLP/whisper-large-v3-turbo-et-verbatim-2604/resolve/310c550922fc1d1bebf3fad41f9b33ede6652bdc/ggml/ggml-model.bin \
 && echo "4e231f931f029850d7ca497efe4223f85c495a27d986d955f9a577ac1cd02edb  /model.bin" | sha256sum -c -

# works whether the build starts in this folder or at the top of the repository
COPY handler.p[y] server/estonian-speech/handler.p[y] /
RUN test -f /handler.py && test -x /app/build/bin/whisper-server

ENV WHISPER_SERVER=/app/build/bin/whisper-server
ENTRYPOINT ["python3", "-u", "/handler.py"]
