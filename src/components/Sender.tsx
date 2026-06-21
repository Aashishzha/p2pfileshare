import { useState, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload,
  Copy,
  Check,
  ArrowLeft,
  File,
  X,
  Wifi,
  Lock,
  AlertCircle,
  Send,
  Link2,
  Share2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { MqttSignaling } from '../lib/mqtt';
import { P2PConnection } from '../lib/webrtc';
import {
  deriveKeyFromCode,
  generateRoomCode,
} from '../lib/crypto';
import { buildShareLink } from '../lib/share';
import { FileSender, formatBytes, formatSpeed, formatTime, type TransferProgress } from '../lib/transfer';

interface SenderProps {
  onBack: () => void;
}

export default function Sender({ onBack }: SenderProps) {
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'waiting' | 'transferring' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [error, setError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareLink, setShareLink] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const connectionRef = useRef<P2PConnection | null>(null);
  const senderRef = useRef<FileSender | null>(null);
  const mqttRef = useRef<MqttSignaling | null>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) setFile(droppedFile);
  }, []);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) setFile(selectedFile);
  }, []);

  const startTransfer = async () => {
    if (!file) return;

    try {
      setStatus('connecting');
      setError('');

      const code = generateRoomCode();
      // Derive the encryption key from the code itself — no separate key needed.
      const key = await deriveKeyFromCode(code);

      setRoomCode(code);
      setShareLink(buildShareLink(code));
      setStatus('waiting');
      setStatusMsg('Preparing secure connection...');

      const mqtt = new MqttSignaling();
      mqttRef.current = mqtt;
      mqtt.onStatus((s) => setStatusMsg(s));
      await mqtt.connect(code);
      setStatusMsg('Waiting for receiver to open the link...');

      const connection = new P2PConnection(mqtt, true);
      connectionRef.current = connection;

      connection.onDataChannelOpen(() => {
        setStatus('transferring');
        const sender = new FileSender(connection, key, file);
        senderRef.current = sender;

        sender.onProgress((p) => setProgress(p));
        sender.onComplete(() => setStatus('done'));
        sender.onError((err) => {
          setError(err);
          setStatus('error');
        });

        sender.start();
      });

      connection.onError((err) => {
        setError(err);
        setStatus('error');
      });

      await connection.init();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start transfer');
      setStatus('error');
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const copyLink = () => {
    navigator.clipboard.writeText(shareLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const shareViaSystem = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'SwiftSend File Transfer',
          text: 'I am sending you a file via SwiftSend. Open this secure link to receive it:',
          url: shareLink,
        });
      } catch {
        // user cancelled
      }
    } else {
      copyLink();
    }
  };

  const cancelTransfer = () => {
    senderRef.current?.cancel();
    connectionRef.current?.close();
    mqttRef.current?.disconnect();
    setStatus('idle');
    setFile(null);
    setRoomCode('');
    setShareLink('');
    setStatusMsg('');
    setProgress(null);
    setError('');
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-white">
      <div className="max-w-2xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <button
            onClick={status === 'idle' ? onBack : cancelTransfer}
            className="w-10 h-10 bg-neutral-900 border border-neutral-800 rounded-xl flex items-center justify-center hover:bg-neutral-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold">Send Files</h1>
            <p className="text-sm text-neutral-400">
              {status === 'idle' && 'Select a file to send'}
              {status === 'connecting' && 'Setting up secure connection...'}
              {status === 'waiting' && 'Waiting for receiver to connect...'}
              {status === 'transferring' && 'Transferring file...'}
              {status === 'done' && 'Transfer complete!'}
              {status === 'error' && 'Transfer failed'}
            </p>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {status === 'idle' && (
            <motion.div
              key="idle"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              {/* Drop Zone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all duration-300 ${
                  isDragging
                    ? 'border-emerald-400 bg-emerald-500/5'
                    : 'border-neutral-700 hover:border-neutral-600 bg-neutral-900/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <div className="w-16 h-16 bg-neutral-800 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Upload className="w-8 h-8 text-neutral-400" />
                </div>
                <p className="text-lg font-medium mb-1">
                  {isDragging ? 'Drop your file here' : 'Drag & drop a file'}
                </p>
                <p className="text-sm text-neutral-500">
                  or click to browse. Supports files up to 50GB.
                </p>
              </div>

              {/* Selected File */}
              {file && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-6 bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex items-center gap-4"
                >
                  <div className="w-12 h-12 bg-emerald-500/10 rounded-lg flex items-center justify-center">
                    <File className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{file.name}</p>
                    <p className="text-sm text-neutral-400">{formatBytes(file.size)}</p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setFile(null);
                    }}
                    className="w-8 h-8 bg-neutral-800 rounded-lg flex items-center justify-center hover:bg-neutral-700 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </motion.div>
              )}

              {/* Start Button */}
              {file && (
                <motion.button
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  onClick={startTransfer}
                  className="mt-6 w-full bg-emerald-500 hover:bg-emerald-400 text-black font-semibold py-4 rounded-xl flex items-center justify-center gap-2 transition-colors"
                >
                  <Send className="w-5 h-5" />
                  Start Secure Transfer
                </motion.button>
              )}

              <p className="mt-4 text-xs text-neutral-600 text-center">
                Both devices need a direct P2P connection. Works best on the same network or with compatible NAT types.
              </p>
            </motion.div>
          )}

          {(status === 'connecting' || status === 'waiting') && (
            <motion.div
              key="waiting"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Connection Status */}
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-8 text-center">
                <div className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-4 animate-pulse">
                  <Wifi className="w-8 h-8 text-emerald-400" />
                </div>
                <h3 className="text-lg font-semibold mb-2">Waiting for Receiver</h3>
                <p className="text-emerald-400 text-sm mb-1">{statusMsg}</p>
                <p className="text-neutral-400 text-sm mb-6">
                  Share the link or QR code below. The receiver connects automatically — no codes to type.
                </p>

                {/* Shareable Link */}
                <div className="bg-neutral-950 border border-emerald-500/20 rounded-xl p-4 mb-4 text-left">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                      <Link2 className="w-3 h-3" />
                      Shareable Link
                    </span>
                  </div>
                  <p className="text-xs font-mono text-neutral-300 break-all mb-3 bg-neutral-900 rounded-lg p-2 max-h-20 overflow-y-auto">
                    {shareLink}
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={copyLink}
                      className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-black text-sm font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 transition-colors"
                    >
                      {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      {copiedLink ? 'Copied!' : 'Copy Link'}
                    </button>
                    <button
                      onClick={shareViaSystem}
                      className="flex-1 bg-neutral-800 hover:bg-neutral-700 text-white text-sm font-semibold py-2.5 rounded-lg flex items-center justify-center gap-2 transition-colors"
                    >
                      <Share2 className="w-4 h-4" />
                      Share
                    </button>
                  </div>
                </div>

                {/* QR Code */}
                <div className="bg-white rounded-xl p-5 mb-4 flex flex-col items-center">
                  {shareLink && (
                    <QRCodeSVG
                      value={shareLink}
                      size={180}
                      level="M"
                      marginSize={2}
                    />
                  )}
                  <p className="text-xs text-neutral-600 mt-3 font-medium">
                    Scan with your phone camera to receive
                  </p>
                </div>

                <div className="flex items-center gap-3 my-4">
                  <div className="flex-1 h-px bg-neutral-800" />
                  <span className="text-xs text-neutral-600 uppercase tracking-wider">Or share manually</span>
                  <div className="flex-1 h-px bg-neutral-800" />
                </div>

                {/* Transfer Code */}
                <div className="bg-neutral-950 border border-neutral-800 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-neutral-500 uppercase tracking-wider flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      Transfer Code
                    </span>
                    <button
                      onClick={() => copyToClipboard(roomCode)}
                      className="text-xs text-emerald-400 flex items-center gap-1 hover:text-emerald-300 transition-colors"
                    >
                      {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedCode ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-2xl font-mono font-bold tracking-wider">{roomCode}</p>
                  <p className="text-xs text-neutral-500 mt-2">
                    This single code is all the receiver needs. It also unlocks the encryption — no separate key.
                  </p>
                </div>
              </div>

              {/* File Info */}
              {file && (
                <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex items-center gap-4">
                  <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center">
                    <File className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{file.name}</p>
                    <p className="text-sm text-neutral-400">{formatBytes(file.size)}</p>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {status === 'transferring' && progress && (
            <motion.div
              key="transferring"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-8">
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 bg-emerald-500/10 rounded-lg flex items-center justify-center">
                    <File className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{file?.name}</p>
                    <p className="text-sm text-neutral-400">
                      {formatBytes(progress.bytesTransferred)} of {formatBytes(progress.totalBytes)}
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mb-4">
                  <div className="h-3 bg-neutral-800 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-emerald-400 rounded-full"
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
              className="bg-neutral-900 border border-emerald-500/20 rounded-2xl p-8 text-center"
            >
              <div className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-emerald-400" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Transfer Complete!</h3>
              <p className="text-neutral-400 mb-6">
                {file?.name} ({formatBytes(file?.size || 0)}) was sent successfully.
              </p>
              <button
                onClick={cancelTransfer}
                className="bg-emerald-500 hover:bg-emerald-400 text-black font-semibold px-8 py-3 rounded-xl transition-colors"
              >
                Send Another File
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
