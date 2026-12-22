KEY=$(grep '^AZURE_SPEECH_KEY=' .env.local | cut -d= -f2- | tr -d '\r" ')
REGION=$(grep '^AZURE_SPEECH_REGION=' .env.local | cut -d= -f2- | tr -d '\r" ')
echo "region=[$REGION] do_dai_key=${#KEY}"
