KEY=$(grep '^AZURE_SPEECH_KEY=' .env.local | cut -d= -f2- | tr -d '\r" ')
REGION=$(grep '^AZURE_SPEECH_REGION=' .env.local | cut -d= -f2- | tr -d '\r" ')
echo "region=[$REGION] do_dai_key=${#KEY}"
URL="https://$REGION.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed"
run() { curl -sS -w '\nTHOI_GIAN %{time_total}s\n' -X POST "$URL" -H "Ocp-Apim-Subscription-Key: $KEY" -H "Content-Type: audio/wav; codecs=audio/pcm; samplerate=16000" -H "Pronunciation-Assessment: $1" --data-binary @test.wav; }

P1=$(echo -n '{"GradingSystem":"HundredMark","Granularity":"Phoneme","PhonemeAlphabet":"IPA"}' | base64 | tr -d '\n')
OUT=$(run "$P1")
echo "NOI TU DO:      $(echo "$OUT" | tail -1)"
echo "--- 300 ky tu dau cua ket qua:"; echo "$OUT" | head -c 300; echo

REF=$(echo "$OUT" | sed '$d' | python3 -c 'import sys,json;print(json.load(sys.stdin)["DisplayText"])')
P2=$(python3 -c 'import json,sys,base64;print(base64.b64encode(json.dumps({"ReferenceText":sys.argv[1],"GradingSystem":"HundredMark","Granularity":"Phoneme","PhonemeAlphabet":"IPA"}).encode()).decode())' "$REF")
OUT2=$(run "$P2")
echo "CO VAN BAN MAU: $(echo "$OUT2" | tail -1)"
