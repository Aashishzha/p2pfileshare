import { motion } from 'framer-motion';
import { Upload, Download, Shield, Zap, Lock, Globe } from 'lucide-react';

interface HomeProps {
  onSend: () => void;
  onReceive: () => void;
}

export default function Home({ onSend, onReceive }: HomeProps) {
  return (
    <div className="min-h-screen bg-neutral-950 text-white flex flex-col">
      {/* Header */}
      <header className="border-b border-neutral-800">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center gap-3">
          <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center border border-emerald-500/20">
            <Zap className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">SwiftSend</h1>
            <p className="text-xs text-neutral-400">Peer-to-Peer File Transfer</p>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          <h2 className="text-4xl md:text-5xl font-bold mb-4 tracking-tight">
            Send Files <span className="text-emerald-400">Directly</span>
          </h2>
          <p className="text-lg text-neutral-400 mb-2">
            No servers. No databases. No size limits.
          </p>
          <p className="text-neutral-500">
            End-to-end encrypted peer-to-peer file transfer. Your files never touch our servers.
          </p>
        </motion.div>

        {/* Action Cards */}
        <div className="grid md:grid-cols-2 gap-6 max-w-2xl w-full mb-16">
          <motion.button
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2, duration: 0.4 }}
            onClick={onSend}
            className="group relative bg-neutral-900 border border-neutral-800 hover:border-emerald-500/40 rounded-2xl p-8 text-left transition-all duration-300 hover:bg-neutral-800/50"
          >
            <div className="w-14 h-14 bg-emerald-500/10 rounded-xl flex items-center justify-center mb-5 group-hover:bg-emerald-500/20 transition-colors">
              <Upload className="w-7 h-7 text-emerald-400" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Send Files</h3>
            <p className="text-neutral-400 text-sm">
              Select files up to 50GB and share a secure code with the receiver.
            </p>
          </motion.button>

          <motion.button
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3, duration: 0.4 }}
            onClick={onReceive}
            className="group relative bg-neutral-900 border border-neutral-800 hover:border-cyan-500/40 rounded-2xl p-8 text-left transition-all duration-300 hover:bg-neutral-800/50"
          >
            <div className="w-14 h-14 bg-cyan-500/10 rounded-xl flex items-center justify-center mb-5 group-hover:bg-cyan-500/20 transition-colors">
              <Download className="w-7 h-7 text-cyan-400" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Receive Files</h3>
            <p className="text-neutral-400 text-sm">
              Open the share link or enter the transfer code to receive files directly.
            </p>
          </motion.button>
        </div>

        {/* Features */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.4 }}
          className="grid grid-cols-3 gap-8 max-w-2xl w-full"
        >
          <div className="text-center">
            <div className="w-10 h-10 bg-neutral-900 rounded-lg flex items-center justify-center mx-auto mb-3 border border-neutral-800">
              <Lock className="w-5 h-5 text-emerald-400" />
            </div>
            <h4 className="text-sm font-medium mb-1">End-to-End Encrypted</h4>
            <p className="text-xs text-neutral-500">AES-256-GCM encryption</p>
          </div>
          <div className="text-center">
            <div className="w-10 h-10 bg-neutral-900 rounded-lg flex items-center justify-center mx-auto mb-3 border border-neutral-800">
              <Globe className="w-5 h-5 text-cyan-400" />
            </div>
            <h4 className="text-sm font-medium mb-1">Peer-to-Peer</h4>
            <p className="text-xs text-neutral-500">Direct browser connection</p>
          </div>
          <div className="text-center">
            <div className="w-10 h-10 bg-neutral-900 rounded-lg flex items-center justify-center mx-auto mb-3 border border-neutral-800">
              <Shield className="w-5 h-5 text-amber-400" />
            </div>
            <h4 className="text-sm font-medium mb-1">No Data Stored</h4>
            <p className="text-xs text-neutral-500">Files never touch servers</p>
          </div>
        </motion.div>
      </main>

      {/* Footer */}
      <footer className="border-t border-neutral-800 py-6 text-center space-y-1">
        <p className="text-xs text-neutral-600">
          Uses WebRTC for P2P transfer and MQTT for connection signaling only.
        </p>
        <p className="text-xs text-neutral-700">
          Chrome or Edge recommended for files larger than 2GB (uses File System Access API for direct disk streaming).
        </p>
      </footer>
    </div>
  );
}
