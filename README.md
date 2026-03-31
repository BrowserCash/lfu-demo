# lfu-demo

A demo showing how to upload large files to a remote hosted browser session using the [Driver](https://driver.dev) platform and the **LFU (Large File Upload) API**.

Playwright's built-in `setInputFiles` streams file bytes over CDP, which becomes slow or fails entirely for large files on remote browsers. The LFU API solves this by accepting the file server-side and injecting it directly into the browser session.

## Prerequisites

- Node.js 18+
- A Driver API token from [app.driver.dev](https://app.driver.dev)

## Setup

```bash
npm install
```

Copy `.env.example` to `.env` and add your token:

```
DRIVER_TOKEN=your_driver_dev_api_key_here
```

## Usage

```bash
# Upload the default test file (100-mb-example-jpg.jpg)
npm test

# Upload a custom file
npx tsx index.ts /path/to/your-file.png
```

> **Note:** The default test file (`100-mb-example-jpg.jpg`) is not included in this repo due to GitHub's file size limit. You can use any large file of your choice by passing its path as an argument.

The script will:

1. Create a hosted browser session via the Driver API
2. Print a viewer URL so you can watch the browser live
3. Navigate to a file upload test page
4. Upload the file using the LFU API
5. Wait 30 seconds (so you can inspect the result in the viewer) then clean up

## LFU API

**Base URL:** `https://lfu-api.driver.dev`

### `POST /upload`

Uploads a file (up to **250 MB**) and sets it on a file input element inside a remote browser session.

#### Request

`Content-Type: multipart/form-data`

| Field      | Type   | Required | Description                                                        |
| ---------- | ------ | -------- | ------------------------------------------------------------------ |
| `cdpUrl`   | string | Yes      | The CDP WebSocket URL of the browser session (`ws://` or `wss://`) |
| `targetId` | string | Yes      | The CDP target ID of the page containing the file input            |
| `selector` | string | Yes      | A CSS selector for the `<input type="file">` element on the page   |
| `file`     | file   | Yes      | The file to upload (max 250 MB, sent as a multipart file field)    |

#### Example

```ts
const formData = new FormData();
formData.append("cdpUrl", cdpUrl);
formData.append("targetId", targetId);
formData.append("selector", "#fileUpload");
formData.append("file", blob, "photo.jpg");

const response = await fetch("https://lfu-api.driver.dev/upload", {
  method: "POST",
  body: formData,
});

const result = await response.json();
```

#### Responses

**Success (200)**

```json
{ "success": true, "fileName": "photo.jpg", "size": 1048576 }
```

**Bad Request (400)** — missing or invalid fields

```json
{ "error": "Missing required field: cdpUrl" }
{ "error": "Missing required field: targetId" }
{ "error": "Missing required field: selector" }
{ "error": "Missing required field: file (must be a file upload)" }
{ "error": "Content-Type must be multipart/form-data" }
```

**Forbidden (403)** — CDP host not allowed

```json
{ "error": "CDP host \"example.com\" is not in the allowed hosts list." }
```

**Payload Too Large (413)** — file exceeds 250 MB limit

```json
{ "error": "File too large: 300.0MB exceeds 250MB limit" }
```

**Internal Server Error (500)** — CDP connection or injection failure

```json
{ "error": "Upload failed: CDP connection timed out" }
{ "error": "Upload failed: Element not found for selector: #fileUpload" }
```

### `GET /health`

Returns server status.

```json
{ "ok": true }
```

#### How it works

Instead of streaming file bytes from your machine through CDP (which is what Playwright's `setInputFiles` does), the LFU API:

1. Receives the file on a server close to the hosted browser
2. Connects to the browser session via the provided `cdpUrl`
3. Uses CDP to attach to the specified `targetId`
4. Locates the file input element matching `selector`
5. Injects the file directly into the DOM — chunked in 4 MB pieces for large files

This avoids the bandwidth and reliability issues of pushing large files over a WebSocket connection.
