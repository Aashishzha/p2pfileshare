import { P2PConnection, type DataChannelMessage } from './webrtc';
import { encryptChunk, decryptChunk } from './crypto';

export const CHUNK_SIZE = 1024 * 1024; // 1MB chunks
const MAX_BUFFERED = 64 * 1024 * 1024; // 64MB max buffered

export interface TransferProgress {
  bytesTransferred: number;
  totalBytes: number;
  speed: number; // bytes per second
  percent: number;
  eta: number; // seconds
}

export class FileSender {
  private connection: P2PConnection;
  private key: CryptoKey;
  private file: File;
  private onProgressCallback: ((progress: TransferProgress) => void) | null = null;
  private onCompleteCallback: (() => void) | null = null;
  private onErrorCallback: ((err: string) => void) | null = null;
  private cancelled = false;
  private chunkIndex = 0;
  private totalChunks = 0;
  private bytesSent = 0;
  private startTime = 0;
  private lastProgressTime = 0;
  private lastBytesSent = 0;
  private pendingAcks = new Set<number>();
  private sending = false;
  private ackReceived = false;
  private ackWaitResolve: (() => void) | null = null;

  constructor(connection: P2PConnection, key: CryptoKey, file: File) {
    this.connection = connection;
    this.key = key;
    this.file = file;
    this.totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  }

  async start() {
    this.startTime = Date.now();
    this.lastProgressTime = this.startTime;

    // Wait for receiver ready
    await this.waitForReady();

    // Send start message
    this.connection.send({
      type: 'start',
      filename: this.file.name,
      filesize: this.file.size,
      totalChunks: this.totalChunks,
      chunkSize: CHUNK_SIZE,
    });

    this.sending = true;
    this.sendChunks();
  }

  private waitForReady(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (this.ackReceived) {
          resolve();
        } else {
          setTimeout(check, 100);
        }
      };
      this.connection.onDataChannelMessage((msg: DataChannelMessage) => {
        if (msg.type === 'ready') {
          this.ackReceived = true;
          resolve();
        }
        if (msg.type === 'ack') {
          this.pendingAcks.delete(msg.index);
          this.ackWaitResolve?.();
        }
      });
      check();
    });
  }

  private async sendChunks() {
    while (this.sending && !this.cancelled && this.chunkIndex < this.totalChunks) {
      // Backpressure: wait if buffer is too full
      while (this.connection.bufferedAmount > MAX_BUFFERED) {
        if (this.cancelled) return;
        await new Promise((r) => setTimeout(r, 50));
      }

      const start = this.chunkIndex * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, this.file.size);
      const slice = this.file.slice(start, end);

      try {
        const arrayBuffer = await slice.arrayBuffer();
        const { iv, ciphertext } = await encryptChunk(this.key, arrayBuffer);

        // Build binary message: [4 bytes index][12 bytes iv][encrypted data]
        const indexBytes = new Uint8Array(4);
        new DataView(indexBytes.buffer).setUint32(0, this.chunkIndex, false);

        const totalLength = 4 + iv.length + ciphertext.byteLength;
        const binaryMsg = new Uint8Array(totalLength);
        binaryMsg.set(indexBytes, 0);
        binaryMsg.set(iv, 4);
        binaryMsg.set(new Uint8Array(ciphertext), 16);

        this.connection.sendBinary(binaryMsg.buffer);

        this.pendingAcks.add(this.chunkIndex);
        this.bytesSent += arrayBuffer.byteLength;
        this.chunkIndex++;

        this.reportProgress();

        // Wait for ack every 32 chunks to prevent overwhelming receiver
        if (this.pendingAcks.size >= 32) {
          await this.waitForAnyAck();
        }
      } catch (err) {
        this.onErrorCallback?.(err instanceof Error ? err.message : 'Encryption failed');
        return;
      }
    }

    if (!this.cancelled && this.chunkIndex >= this.totalChunks) {
      // Wait for all acks
      while (this.pendingAcks.size > 0 && !this.cancelled) {
        await this.waitForAnyAck();
      }
      this.connection.send({ type: 'end' });
      this.onCompleteCallback?.();
    }
  }

  private async waitForAnyAck(): Promise<void> {
    if (this.pendingAcks.size === 0) return;
    return new Promise((resolve) => {
      this.ackWaitResolve = resolve;
      setTimeout(() => {
        this.ackWaitResolve = null;
        resolve();
      }, 5000);
    });
  }

  private reportProgress() {
    const now = Date.now();
    if (now - this.lastProgressTime < 200) return;

    const interval = (now - this.lastProgressTime) / 1000;
    const speed = interval > 0 ? (this.bytesSent - this.lastBytesSent) / interval : 0;
    const remaining = this.file.size - this.bytesSent;
    const eta = speed > 0 ? remaining / speed : 0;

    this.onProgressCallback?.({
      bytesTransferred: this.bytesSent,
      totalBytes: this.file.size,
      speed,
      percent: (this.bytesSent / this.file.size) * 100,
      eta,
    });

    this.lastProgressTime = now;
    this.lastBytesSent = this.bytesSent;
  }

  onProgress(cb: (progress: TransferProgress) => void) {
    this.onProgressCallback = cb;
  }

  onComplete(cb: () => void) {
    this.onCompleteCallback = cb;
  }

  onError(cb: (err: string) => void) {
    this.onErrorCallback = cb;
  }

  cancel() {
    this.cancelled = true;
    this.sending = false;
  }
}

export class FileReceiver {
  private connection: P2PConnection;
  private key: CryptoKey;
  private onProgressCallback: ((progress: TransferProgress) => void) | null = null;
  private onCompleteCallback: ((filename: string, blob: Blob) => void) | null = null;
  private onStartCallback: ((filename: string, filesize: number) => void) | null = null;
  private onErrorCallback: ((err: string) => void) | null = null;
  private cancelled = false;
  private chunks: Map<number, ArrayBuffer> = new Map();
  private totalChunks = 0;
  private fileSize = 0;
  private fileName = '';
  private receivedChunks = 0;
  private bytesReceived = 0;
  private startTime = 0;
  private lastProgressTime = 0;
  private lastBytesReceived = 0;
  private writableStream: any | null = null;
  private usingFileSystem = false;

  constructor(connection: P2PConnection, key: CryptoKey) {
    this.connection = connection;
    this.key = key;
  }

  // Optionally provide a writable stream (from showSaveFilePicker triggered by a
  // user click) so large files stream straight to disk instead of into memory.
  // Any chunks already buffered in memory are flushed to disk first, in order.
  async setWritableStream(writable: any) {
    this.writableStream = writable;
    // Flush already-received chunks (in order) so nothing is lost or reordered.
    // Loop until the buffer is empty — chunks may keep arriving during the flush
    // (they still go to memory because usingFileSystem is not yet true).
    let nextIndex = 0;
    while (this.chunks.size > 0) {
      const chunk = this.chunks.get(nextIndex);
      if (chunk) {
        await writable.write(new Uint8Array(chunk));
        this.chunks.delete(nextIndex);
        nextIndex++;
      } else {
        // The next in-order chunk hasn't arrived yet; wait briefly.
        const remaining = Array.from(this.chunks.keys()).sort((a, b) => a - b);
        if (remaining.length > 0 && remaining[0] > nextIndex) {
          // There's a gap — wait for the missing chunk to arrive.
          await new Promise((r) => setTimeout(r, 30));
        } else {
          break;
        }
      }
    }
    this.usingFileSystem = true;
  }

  sendReady() {
    this.connection.send({ type: 'ready' });
  }

  setupHandlers() {
    this.connection.onDataChannelMessage(async (msg: DataChannelMessage) => {
      if (msg.type === 'start') {
        this.fileName = msg.filename;
        this.fileSize = msg.filesize;
        this.totalChunks = msg.totalChunks;
        this.startTime = Date.now();
        this.lastProgressTime = this.startTime;

        // Note: if a writable stream was provided via setWritableStream() (from a
        // user click), chunks stream straight to disk. Otherwise they buffer in
        // memory and auto-download when complete — fully automatic, no prompts.
        this.onStartCallback?.(msg.filename, msg.filesize);
      } else if (msg.type === 'end') {
        await this.finalize();
      } else if ((msg as any).binary) {
        await this.handleBinaryChunk((msg as any).binary as ArrayBuffer);
      }
    });
  }

  private async handleBinaryChunk(binary: ArrayBuffer) {
    if (this.cancelled) return;

    try {
      const view = new DataView(binary);
      const index = view.getUint32(0, false);
      const iv = new Uint8Array(binary, 4, 12);
      const ciphertext = binary.slice(16);

      const decrypted = await decryptChunk(this.key, iv, ciphertext);

      if (this.usingFileSystem && this.writableStream) {
        await this.writableStream.write(new Uint8Array(decrypted));
      } else {
        this.chunks.set(index, decrypted);
      }

      this.receivedChunks++;
      this.bytesReceived += decrypted.byteLength;

      // Send ack
      this.connection.send({ type: 'ack', index });

      this.reportProgress();
    } catch (err) {
      this.onErrorCallback?.(err instanceof Error ? err.message : 'Decryption failed');
    }
  }

  private async finalize() {
    if (this.usingFileSystem && this.writableStream) {
      await this.writableStream.close();
      this.onCompleteCallback?.(this.fileName, new Blob([]));
    } else {
      // Reassemble from memory
      const orderedChunks: ArrayBuffer[] = [];
      for (let i = 0; i < this.totalChunks; i++) {
        const chunk = this.chunks.get(i);
        if (!chunk) {
          this.onErrorCallback?.(`Missing chunk ${i}`);
          return;
        }
        orderedChunks.push(chunk);
      }
      const blob = new Blob(orderedChunks);
      this.onCompleteCallback?.(this.fileName, blob);
    }
  }

  private reportProgress() {
    const now = Date.now();
    if (now - this.lastProgressTime < 200) return;

    const interval = (now - this.lastProgressTime) / 1000;
    const speed = interval > 0 ? (this.bytesReceived - this.lastBytesReceived) / interval : 0;
    const remaining = this.fileSize - this.bytesReceived;
    const eta = speed > 0 ? remaining / speed : 0;

    this.onProgressCallback?.({
      bytesTransferred: this.bytesReceived,
      totalBytes: this.fileSize,
      speed,
      percent: (this.bytesReceived / this.fileSize) * 100,
      eta,
    });

    this.lastProgressTime = now;
    this.lastBytesReceived = this.bytesReceived;
  }

  onStart(cb: (filename: string, filesize: number) => void) {
    this.onStartCallback = cb;
  }

  onProgress(cb: (progress: TransferProgress) => void) {
    this.onProgressCallback = cb;
  }

  onComplete(cb: (filename: string, blob: Blob) => void) {
    this.onCompleteCallback = cb;
  }

  onError(cb: (err: string) => void) {
    this.onErrorCallback = cb;
  }

  cancel() {
    this.cancelled = true;
    if (this.writableStream) {
      this.writableStream.close().catch(() => {});
    }
  }
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function formatSpeed(bytesPerSecond: number): string {
  return formatBytes(bytesPerSecond) + '/s';
}

export function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '--:--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins > 99) return '99:59+';
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}
