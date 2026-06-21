import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Download,
  Lock,
  Wifi,
  File,
  AlertCircle,
  Check,
  Save,
  Link2,
} from 'lucide-react';
import { MqttSignaling } from '../lib/mqtt';
import { P2PConnection } from '../lib/webrtc';
import { deriveKeyFromCode } from '../lib/crypto';
import { parseShareHash } from '../lib/share';
import { FileReceiver, formatBytes, formatSpeed, formatTime, type TransferProgress } from '../lib/transfer';
import type { SharedLinkData } from '../App';

interface ReceiverProps {
  onBack: () => void;
  initialData?: SharedLinkData;
}

export default function Receiver({ onBack, initialData }: ReceiverProps) {
  const hasLinkData = Boolean(initialData?.roomCode);
  const [roomCode, setRoomCode] = useState(initialData?.roomCode?.toUpperCase() || '');
  const [status, setStatus] = useState<'input' | 'connecting' | 'receiving' | 'done' | 'error'>(
    hasLinkData ? 'connecting' : 'input'
  );
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [fileInfo, setFileInfo] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [savedToDisk, setSavedToDisk] = useState(false);
  const [diskStreaming, setDiskStreaming] = useState(false);

  const connectionRef = useRef<P2PConnection | null>(null);
  const receiverRef = useRef<FileReceiver | null>(null);
  const mqttRef = useRef<MqttSignaling | null>(null);
  const autoStartedRef = useRef(false);

  const startReceiving = async (overrideCode?: string) => {
    const useCode = (overrideCode ?? roomCode).toUpperCase().trim();
    if (!useCode) return;

    try {
      setStatus('connecting');
      setError('');
      setStatusMsg('Preparing secure connection...');

      // The encryption key is derived from the code — no separate key needed.
      const key = await deriveKeyFromCode(useCode);

      const mqtt = new MqttSignaling();
      mqttRef.current = mqtt;
      mqtt.onStatus((s) => setStatusMsg(s));
      await mqtt.connect(useCode);
      setStatusMsg('Waiting for sender (P2P handshake)...');

      const connection = new P2PConnection(mqtt, false);
      connectionRef.current = connection;

      connection.onDataChannelOpen(() => {
        setStatus('receiving');
        receiver.sendReady();
      });

      connection.onError((err) => {
        setError(err);
        setStatus('error');
      });

      const receiver = new FileReceiver(connection, key);
      receiverRef.current = receiver;

      receiver.onStart((name, size) => {
        setFileInfo({ name, size });
      });

      receiver.onProgress((p) => setProgress(p));

      receiver.onComplete((filename, blob) => {
        setStatus('done');
        if (blob.size > 0) {
          // Download via blob (fallback for browsers without File System Access API)
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } else {
          setSavedToDisk(true);
        }
      });

      receiver.onError((err) => {
        setError(err);
        setStatus('error');
      });

      receiver.setupHandlers();
      await connection.init();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect');
      setStatus('error');
    }
  };

  // Optional: let the user stream a large file straight to disk. Must be called
  // from a click (browser requires a user gesture for the save dialog).
  const enableDiskStreaming = async () => {
    if (!receiverRef.current || !('showSaveFilePicker' in window)) return;
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: fileInfo?.name || 'received-file',
      });
      const writable = await handle.createWritable();
      await receiverRef.current.setWritableStream(writable);
      setDiskStreaming(true);
    } catch {
      // user cancelled the dialog — keep buffering to memory
    }
  };

  // Lets the receiver paste the entire share link; we extract code + key from it.
  const handlePasteLink = (value: string) => {
    const trimmed = value.trim();
    // Try to pull a hash out of a full URL, or treat the whole thing as a hash.
    const hashIndex = trimmed.indexOf('#');
    const hashPart = hashIndex > -1 ? trimmed.slice(hashIndex) : '#' + trimmed;
    const parsed = parseShareHash(hashPart);
    if (parsed) {
      setRoomCode(parsed.roomCode);
      // Auto-connect immediately for a smooth experience.
      startReceiving(parsed.roomCode);
    }
  };

  const cancelTransfer = () => {
    receiverRef.current?.cancel();
    connectionRef.current?.close();
    mqttRef.current?.disconnect();
    setStatus('input');
    setProgress(null);
    setFileInfo(null);
    setError('');
    setSavedToDisk(false);
    setDiskStreaming(false);
    setStatusMsg('');
    // Keep roomCode so the user can retry without re-entering.
    autoStartedRef.current = false;
  };

  // Auto-start when opened via a shared link (code prefilled).
  useEffect(() => {
    if (initialData?.roomCode && !autoStartedRef.current) {
      autoStartedRef.current = true;
      // Pass the code explicitly so we don't depend on state timing.
      startReceiving(initialData.roomCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData]);

  return (
    <div className="min-h-screen bg-neutral-950 text-white">
      <div className="max-w-2xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <button
            onClick={status === 'input' ? onBack : cancelTransfer}
            className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded-xl flex items-center justify-center hover:bg-neutral-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold">Receive Files</h1>
            <p className="text-sm text-neutral-400">
              {status === 'input' && 'Open the link or enter the transfer code'}
              {status === 'connecting' && 'Connecting to sender...'}
              {status === 'receiving' && 'Receiving file...'}
              {status === 'done' && 'Transfer complete!'}
              {status === 'error' && 'Transfer failed'}
            </p>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {status === 'input' && (
            <motion.div
              key="input"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Paste full link — easiest path */}
              <div className="bg-neutral-900 border border-cyan-500/20 rounded-2xl p-6">
                <label className="block text-sm font-medium mb-2 text-cyan-400 flex items-center gap-2">
                  <Link2 className="w-4 h-4" />
                  Paste the share link
                </label>
                <input
                  type="text"
                  onChange={(e) => handlePasteLink(e.target.value)}
                  placeholder="Paste the full link the sender gave you..."
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-sm placeholder:text-neutral-700 focus:outline-none focus:border-cyan-500/50 transition-colors"
                />
                <p className="text-xs text-neutral-500 mt-2">
                  Pasting a valid link connects you automatically. Or enter the details manually below.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-neutral-800" />
                <span className="text-xs text-neutral-600 uppercase tracking-wider">Or enter the code</span>
                <div className="flex-1 h-px bg-neutral-800" />
              </div>

              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-5">
                {/* Transfer Code Input */}
                <div>
                  <label className="block text-sm font-medium mb-2 text-neutral-300 flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    Transfer Code
                  </label>
                  <input
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="ABCD123XYZ"
                    maxLength={10}
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-lg font-mono tracking-wider uppercase placeholder:text-neutral-700 focus:outline-none focus:border-cyan-500/50 transition-colors"
                  />
                  <p className="text-xs text-neutral-500 mt-2">
                    This single code is all you need — it securely unlocks the file. No separate key required.
                  </p>
                </div>
              </div>

              <button
                onClick={() => startReceiving()}
                disabled={!roomCode}
                className="w-full bg-cyan-500 hover:bg-cyan-400 disabled:bg-neutral-800 disabled:text-neutral-600 text-black font-semibold py-4 rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-5 h-5" />
                Connect & Receive
              </button>

              <p className="mt-4 text-xs text-neutral-600 text-center">
                Both devices need a direct P2P connection. Works best on the same network or with compatible NAT types.
              </p>
            </motion.div>
          )}

          {status === 'connecting' && (
            <motion.div
              key="connecting"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-neutral-900 border border-neutral-800 rounded-2xl p-12 text-center"
            >
              <div className="w-16 h-16 bg-cyan-500/10 rounded-full flex items-center justify-center mx-auto mb-4 animate-pulse">
                <Wifi className="w-8 h-8 text-cyan-400" />
              </div>
              <h3 className="text-lg font-semibold mb-2">Connecting automatically...</h3>
              <p className="text-neutral-400 text-sm">
                {statusMsg || 'Establishing a secure peer-to-peer connection with the sender.'}
              </p>
              <p className="text-xs text-neutral-600 mt-4">
                Keep this tab open. The file will start transferring as soon as the sender is ready.
              </p>
            </motion.div>
          )}

          {status === 'receiving' && progress && fileInfo && (
            <motion.div
              key="receiving"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-8">
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 bg-cyan-500/10 rounded-lg flex items-center justify-center">
                    <File className="w-6 h-6 text-cyan-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{fileInfo.name}</p>
                    <p className="text-sm text-neutral-400">
                      {formatBytes(progress.bytesTransferred)} of {formatBytes(progress.totalBytes)}
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mb-4">
                  <div className="h-3 bg-neutral-800 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-cyan-400 rounded-full"
                      initial={{ width: 0 }}
                      animate={{ width: `${progress.percent}%` }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div className="bg-neutral-950 rounded-lg p-3">
                    <p className="text-lg font-semibold">{progress.percent.toFixed(1)}%</p>
                    <p className="text-xs text-neutral-500">Complete</p>
                  </div>
                  <div className="bg-neutral-950 rounded-lg p-3">
                    <p className="text-lg font-semibold">{formatSpeed(progress.speed)}</p>
                    <p className="text-xs text-neutral-500">Speed</p>
                  </div>
                  <div className="bg-neutral-950 rounded-lg p-3">
                    <p className="text-lg font-semibold">{formatTime(progress.eta)}</p>
                    <p className="text-xs text-neutral-500">Remaining</p>
                  </div>
                </div>
              </div>

              {/* Large-file disk streaming option */}
              {'showSaveFilePicker' in window &&
                fileInfo.size > 1024 * 1024 * 1024 &&
                !diskStreaming && (
                  <button
                    onClick={enableDiskStreaming}
                    className="mt-4 w-full bg-cyan-500/10 border border-cyan-500/30 hover:bg-cyan-500/20 text-cyan-300 font-medium py-3 rounded-xl flex items-center justify-center gap-2 transition-colors"
                  >
                    <Save className="w-5 h-5" />
                    Save directly to disk (recommended for large files)
                  </button>
                )}
              {diskStreaming && (
                <p className="mt-4 text-center text-sm text-cyan-400 flex items-center justify-center gap-2">
                  <Save className="w-4 h-4" /> Streaming directly to your chosen file.
                </p>
              )}

              <button
                onClick={cancelTransfer}
                className="mt-4 w-full bg-neutral-900 border border-neutral-800 hover:border-red-500/40 text-red-400 font-medium py-3 rounded-xl transition-colors"
              >
                Cancel Transfer
              </button>
            </motion.div>
          )}

          {status === 'done' && (
            <motion.div
              key="done"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-neutral-900 border border-cyan-500/20 rounded-2xl p-8 text-center"
            >
              <div className="w-16 h-16 bg-cyan-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                {savedToDisk ? <Save className="w-8 h-8 text-cyan-400" /> : <Check className="w-8 h-8 text-cyan-400" />}
              </div>
              <h3 className="text-xl font-semibold mb-2">Transfer Complete!</h3>
              <p className="text-neutral-400 mb-2">
                {fileInfo?.name} ({formatBytes(fileInfo?.size || 0)})
              </p>
              {savedToDisk ? (
                <p className="text-sm text-cyan-400 mb-6">Saved directly to your chosen location.</p>
              ) : (
                <p className="text-sm text-cyan-400 mb-6">File download started automatically.</p>
              )}
              <button
                onClick={cancelTransfer}
                className="bg-cyan-500 hover:bg-cyan-400 text-black font-semibold px-8 py-3 rounded-xl transition-colors"
              >
                Receive Another File
              </button>
            </motion.div>
          )}

          {status === 'error' && (
            <motion.div
              key="error"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-neutral-900 border border-red-500/20 rounded-2xl p-8 text-center"
            >
              <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertCircle className="w-8 h-8 text-red-400" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Transfer Failed</h3>
              <p className="text-neutral-400 mb-6">{error}</p>
              <button
                onClick={cancelTransfer}
                className="bg-neutral-800 hover:bg-neutral-700 text-white font-medium px-8 py-3 rounded-xl transition-colors"
              >
                Try Again
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
