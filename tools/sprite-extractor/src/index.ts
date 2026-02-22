import ffmpeg from "fluent-ffmpeg";
import sharp from "sharp";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const ANIMATIONS_DIR = path.resolve(__dirname, "../../../pixijs/art/animations");
const PUBLIC_ASSETS_DIR = path.resolve(__dirname, "../../../pixijs/milo/public/assets");
const TARGET_FPS = 24;

interface CliArgs {
  fps: number;
  threshold: number;
}

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  let fps = TARGET_FPS;
  let threshold = 165;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--fps" && args[i + 1]) {
      fps = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === "--threshold" && args[i + 1]) {
      threshold = parseInt(args[i + 1], 10);
      i++;
    }
  }

  return { fps, threshold };
}

function getVideoDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);
      const duration = metadata.format.duration;
      if (duration === undefined) return reject(new Error("Could not determine video duration"));
      resolve(duration);
    });
  });
}

function extractFrameAt(videoPath: string, timestamp: number, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .seekInput(timestamp)
      .frames(1)
      .output(outputPath)
      .on("end", () => resolve())
      .on("error", (err) => reject(err))
      .run();
  });
}

function colorDistance(data: Buffer, idx: number, bgR: number, bgG: number, bgB: number): number {
  const dr = data[idx] - bgR;
  const dg = data[idx + 1] - bgG;
  const db = data[idx + 2] - bgB;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function sampleBackgroundColor(data: Buffer, width: number, height: number): [number, number, number] {
  // Sample many pixels along all 4 borders to get a robust background color estimate
  const samples: [number, number, number][] = [];

  const addSample = (pixelIdx: number) => {
    const i = pixelIdx * 4;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  };

  // Sample every 10th pixel along the borders
  const step = 10;
  for (let x = 0; x < width; x += step) {
    addSample(x);                          // top row
    addSample((height - 1) * width + x);   // bottom row
  }
  for (let y = 0; y < height; y += step) {
    addSample(y * width);                  // left column
    addSample(y * width + width - 1);      // right column
  }

  // Use median to avoid outliers (e.g. if a character touches an edge)
  samples.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
  const mid = Math.floor(samples.length / 2);
  return samples[mid];
}

async function removeBackground(inputPath: string, outputPath: string, threshold: number): Promise<void> {
  const image = sharp(inputPath);
  const { width, height } = await image.metadata();

  if (!width || !height) throw new Error("Could not read image dimensions");

  const { data } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  const [bgR, bgG, bgB] = sampleBackgroundColor(data, width, height);

  const visited = new Uint8Array(width * height);
  const queue: number[] = [];

  const isBackground = (idx: number) => colorDistance(data, idx * 4, bgR, bgG, bgB) <= threshold;

  // Seed from all border pixels that match background
  for (let x = 0; x < width; x++) {
    if (isBackground(x)) queue.push(x);
    const bottomIdx = (height - 1) * width + x;
    if (isBackground(bottomIdx)) queue.push(bottomIdx);
  }
  for (let y = 1; y < height - 1; y++) {
    const leftIdx = y * width;
    if (isBackground(leftIdx)) queue.push(leftIdx);
    const rightIdx = y * width + (width - 1);
    if (isBackground(rightIdx)) queue.push(rightIdx);
  }

  for (const idx of queue) {
    visited[idx] = 1;
  }

  // BFS flood-fill using 8-connected neighbors for better edge coverage
  while (queue.length > 0) {
    const pixelIdx = queue.shift()!;
    const x = pixelIdx % width;
    const y = (pixelIdx - x) / width;

    data[pixelIdx * 4 + 3] = 0;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const n = ny * width + nx;
        if (!visited[n] && isBackground(n)) {
          visited[n] = 1;
          queue.push(n);
        }
      }
    }
  }

  // Second pass: erode fringe pixels — any non-transparent pixel that borders
  // a transparent pixel and is close-ish to the background gets removed too.
  const fringeThreshold = threshold * 0.7;
  const isFringe = (idx: number) => colorDistance(data, idx * 4, bgR, bgG, bgB) <= fringeThreshold;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (data[idx * 4 + 3] === 0) continue; // already transparent

      // Check if this pixel borders a transparent pixel
      let bordersTransparent = false;
      for (let dy = -1; dy <= 1 && !bordersTransparent; dy++) {
        for (let dx = -1; dx <= 1 && !bordersTransparent; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          if (data[(ny * width + nx) * 4 + 3] === 0) {
            bordersTransparent = true;
          }
        }
      }

      if (bordersTransparent && isFringe(idx)) {
        data[idx * 4 + 3] = 0;
      }
    }
  }

  removeBluePixels(data, width, height);

  await sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(outputPath);
}

function removeBluePixels(data: Buffer, width: number, height: number): void {
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    if (data[idx + 3] === 0) continue;

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    // Remove pixels where blue channel dominates over red and green
    if (b > 60 && b > r * 1.3 && b > g * 1.3) {
      data[idx + 3] = 0;
    }
  }
}

async function processVideo(videoPath: string, fps: number, threshold: number): Promise<void> {
  const videoName = path.basename(videoPath, path.extname(videoPath));
  const outputDir = path.join(path.dirname(videoPath), videoName);
  const publicDir = path.join(PUBLIC_ASSETS_DIR, videoName);

  console.log(`Processing: ${videoName}`);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });

  const duration = await getVideoDuration(videoPath);
  const numFrames = Math.round(duration * fps);
  console.log(`  Duration: ${duration.toFixed(2)}s → ${numFrames} frames @ ${fps} FPS`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `sprite-${videoName}-`));

  try {
    const timestamps: number[] = [];
    for (let i = 0; i < numFrames; i++) {
      timestamps.push(i / fps);
    }

    for (let i = 0; i < timestamps.length; i++) {
      const frameNum = String(i + 1).padStart(3, "0");
      const tmpFramePath = path.join(tmpDir, `frame-${frameNum}.png`);
      const frameName = `${videoName}-frame-${frameNum}.png`;
      const outputPath = path.join(outputDir, frameName);

      await extractFrameAt(videoPath, timestamps[i], tmpFramePath);
      await removeBackground(tmpFramePath, outputPath, threshold);

      // Copy to public assets for PixiJS
      fs.copyFileSync(outputPath, path.join(publicDir, frameName));

      console.log(`  Frame ${frameNum} (t=${timestamps[i].toFixed(2)}s)`);
    }

    console.log(`  Output: ${outputDir}/`);
    console.log(`  Assets: ${publicDir}/`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const { fps, threshold } = parseArgs();

  console.log(`Sprite Extractor`);
  console.log(`  FPS: ${fps}`);
  console.log(`  Color distance threshold: ${threshold}`);
  console.log(`  Source: ${ANIMATIONS_DIR}`);
  console.log();

  if (!fs.existsSync(ANIMATIONS_DIR)) {
    console.error(`Animations directory not found: ${ANIMATIONS_DIR}`);
    process.exit(1);
  }

  const videos = fs.readdirSync(ANIMATIONS_DIR)
    .filter((f) => f.endsWith(".mp4"))
    .sort();

  if (videos.length === 0) {
    console.error("No .mp4 files found");
    process.exit(1);
  }

  console.log(`Found ${videos.length} videos\n`);

  for (const video of videos) {
    await processVideo(path.join(ANIMATIONS_DIR, video), fps, threshold);
    console.log();
  }

  console.log("Done!");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
