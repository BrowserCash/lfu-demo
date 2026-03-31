import { chromium } from "playwright-core";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { config } from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, ".env") });

const DRIVER_API = "https://api.driver.dev";
const DRIVER_TOKEN = process.env.DRIVER_TOKEN;
const LFU_URL = "https://lfu-api.driver.dev";

if (!DRIVER_TOKEN) {
  console.error("Set DRIVER_TOKEN env var (get one at https://app.driver.dev)");
  process.exit(1);
}

async function createSession(): Promise<{ sessionId: string; cdpUrl: string }> {
  console.log("Creating hosted browser session...");
  const res = await fetch(`${DRIVER_API}/v1/browser/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${DRIVER_TOKEN}`,
    },
    body: JSON.stringify({ type: "hosted" }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Failed to create session: ${res.status} ${JSON.stringify(body)}`);
  }

  const data = await res.json();
  console.log(`Session created: ${data.sessionId} (served by ${data.servedBy})`);

  if (!data.cdpUrl) {
    throw new Error("Session created but no cdpUrl returned");
  }

  return { sessionId: data.sessionId, cdpUrl: data.cdpUrl };
}

async function stopSession(sessionId: string): Promise<void> {
  console.log(`Stopping session ${sessionId}...`);
  const res = await fetch(`${DRIVER_API}/v1/browser/session?sessionId=${sessionId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${DRIVER_TOKEN}` },
  });
  if (res.ok) {
    console.log("Session stopped.");
  } else {
    console.error(`Failed to stop session: ${res.status}`);
  }
}

(async () => {
  const { sessionId, cdpUrl } = await createSession();

  try {
    // Print viewer URL
    console.log(`Viewer: https://viewer.driver.dev/?ws=${encodeURIComponent(cdpUrl)}`);

    // Connect via Playwright
    console.log("Connecting to browser via CDP...");
    const browser = await chromium.connectOverCDP(cdpUrl);
    const defaultContext = browser.contexts()[0];
    const page = defaultContext.pages()[0];

    // Navigate to the upload test page
    await page.goto("https://browser-tests-alpha.vercel.app/api/upload-test");
    console.log("Page loaded, ready for file upload via LFU...");

    // Get the CDP target ID for this page
    const session = await page.context().newCDPSession(page);
    const { targetInfo } = await session.send("Target.getTargetInfo");
    const targetId = targetInfo.targetId;
    console.log(`Target ID: ${targetId}`);

    // Build the multipart form data to send to LFU
    const customFile = process.argv[2];
    const filePath = customFile ? (customFile.startsWith("/") || customFile.includes(":") ? customFile : join(process.cwd(), customFile)) : join(__dirname, "100-mb-example-jpg.jpg");
    const fileName = filePath.split(/[/\\]/).pop()!;
    const fileBuffer = readFileSync(filePath);
    const blob = new Blob([fileBuffer]);

    const formData = new FormData();
    formData.append("cdpUrl", cdpUrl);
    formData.append("targetId", targetId);
    formData.append("selector", "#fileUpload");
    formData.append("file", blob, fileName);

    console.log(`Uploading ${(fileBuffer.length / 1024 / 1024).toFixed(1)}MB file via LFU server...`);

    const response = await fetch(`${LFU_URL}/upload`, {
      method: "POST",
      body: formData,
    });

    const result = await response.json();

    if (response.ok) {
      console.log("Upload successful:", result);
    } else {
      console.error("Upload failed:", result);
    }

    console.log("Waiting 30s before cleanup...");
    await new Promise((resolve) => setTimeout(resolve, 30_000));

    await browser.close();
  } finally {
    await stopSession(sessionId);
  }
})().catch((error) => console.error(error));
