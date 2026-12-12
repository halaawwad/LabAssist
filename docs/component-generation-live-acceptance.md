# Isolated component generation acceptance

Do not make a real provider request until the owner explicitly approves it. The offline browser test uses controlled providers; it does not establish real Gemini visual quality. The isolated PostgreSQL database is `labassist_generation_migration_test` in container `labassist-codex-generation-test-20261207`. It was created and migrated with `npm run db:prepare`; existing databases were not reset.

The browser acceptance test can create an active project and write its two synthetic student credentials to `temp/generation-manual-test-account.json` when `GENERATION_ACCEPTANCE_ACCOUNT_FILE` is set. That file contains a password: keep it local and do not commit it. The configured test database is recorded in the file.

PowerShell backend, offline by default (run in a new terminal):

```powershell
cd D:\LabAssist\LabAssist\backend\api
$env:DATABASE_URL='postgresql://postgres@127.0.0.1:61994/labassist_generation_migration_test?schema=labassist_student'
$env:PORT='3102'
$env:PUBLIC_APP_URL='http://127.0.0.1:5303'
$env:CORS_ORIGINS='http://127.0.0.1:5303'
$env:MAIL_ENCRYPTION_KEY='a' * 64
$env:COMPONENT_CHROMIUM_PATH='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:GEMINI_API_KEY=' '
$env:TAVILY_API_KEY=' '
npm run start:dev
```

Student web application, in another terminal:

```powershell
cd D:\LabAssist\LabAssist\frontend\student
$env:VITE_API_URL='http://127.0.0.1:3102/v1'
$env:VITE_LABASSIST_API_URL='http://127.0.0.1:3102'
$env:VITE_AUTH_MODE='api'
npm run dev -- --host 127.0.0.1 --port 5303 --strictPort
```

The Docker container must already be running and PostgreSQL reachable on 61994; restarting a container with a dynamically assigned host port can change its actual published port. The offline settings intentionally disable generation. After explicit approval only, use a separately configured Gemini credential and leave the fallback model unset unless separately approved. Check that no other queued jobs can consume the approved budget before enabling a real provider.

For `Adafruit BME280 2652`, intact saved evidence for that exact name exists in `backend/api/data/component-evidence`. A matching complete snapshot is reused without Tavily. This is integrity and identity-name verification, not proof that every picture is relevant; the independent verifier must still decide that. If no usable snapshot exists, discovery can use up to three Tavily searches by default, capped at four when configured, plus bounded public document/image downloads. Each background job can issue at most 15 Gemini requests in total, including retries; each logical extraction or distinct candidate review can issue at most three. There are at most three geometry corrections and four visual reviews. A fallback model is off by default. One extraction and one review are the minimum if no correction is needed; provider failures, corrections, or worker recovery can increase the count. A new job gets its own request budget.

Google's published Standard price for Gemini 3.1 Flash-Lite is $0.25 per million text/image/video input tokens and $1.50 per million output tokens; free-tier eligibility and quota depend on the account. As an illustration only, 100,000 input tokens plus 20,000 output tokens would be about $0.055 on the paid tier. The actual bill cannot be determined from image bytes alone, and the request cap is not a monetary cap. Verify account limits, billing status and the current [official Gemini prices](https://ai.google.dev/gemini-api/docs/pricing) before approval. Do not enable billing or an alternative model as part of this procedure.

After approval, sign in with the local test account, search the exact component in Catalog, press Request component, observe the background stages and completion notification, open its details, and press Open in 3D Lab. Check that the evidence corresponds to the exact product, visually compare the final model with its photographs, inspect the documented terminal mapping, connect an appropriate wire, move and rotate the part, save and reopen the circuit, then request the exact component from the second student account. Confirm the second request reuses the catalog model without another provider call. A failed visual review or invalid terminal must not create an approved catalog entry. Capture request counts and screenshots for review.
