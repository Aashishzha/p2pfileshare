import { MqttSignaling, type SignalMessage } from './mqtt';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
];

export type DataChannelMessage =
  | { type: 'start'; filename: string; filesize: number; totalChunks: number; chunkSize: number }
  | { type: 'chunk'; index: number; iv: string; data: string }
  | { type: 'end' }
  | { type: 'ack'; index: number }
  | { type: 'ready' }
  | { type: 'error'; message: string };

export class P2PConnection {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private signaling: MqttSignaling;
  private isInitiator: boolean;
  private onDataChannelOpenCallback: (() => void) | null = null;
  private onDataChannelMessageCallback: ((msg: DataChannelMessage) => void) | null = null;
  private onDataChannelCloseCallback: (() => void) | null = null;
  private onErrorCallback: ((err: string) => void) | null = null;
  private iceCandidatesQueue: RTCIceCandidateInit[] = [];
  private remoteDescriptionSet = false;
  private helloInterval: ReturnType<typeof setInterval> | null = null;
  private offerSent = false;

  constructor(signaling: MqttSignaling, isInitiator: boolean) {
    this.signaling = signaling;
    this.isInitiator = isInitiator;
  }

  async init() {
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.signaling.send(
          { type: 'ice', candidate: event.candidate.toJSON() },
          'ice'
        );
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.pc?.connectionState === 'failed') {
        this.onErrorCallback?.('Connection failed. Please try again.');
      }
    };

    this.signaling.onMessage((msg: SignalMessage) => {
      this.handleSignalingMessage(msg);
    });

    if (this.isInitiator) {
      this.dc = this.pc.createDataChannel('fileTransfer', {
        ordered: true,
      });
      this.setupDataChannel(this.dc);
      // Wait for the receiver to announce itself ("hello") before sending the
      // offer. Until then, periodically ping so a late-joining receiver knows
      // we're here.
      this.startHelloPing();
    } else {
      this.pc.ondatachannel = (event) => {
        this.dc = event.channel;
        this.setupDataChannel(this.dc);
      };
      // Announce our presence so the initiator sends us an offer.
      this.signaling.send({ type: 'hello' }, 'control');
      this.helloInterval = setInterval(() => {
        if (!this.remoteDescriptionSet) {
          this.signaling.send({ type: 'hello' }, 'control');
        } else if (this.helloInterval) {
          clearInterval(this.helloInterval);
          this.helloInterval = null;
        }
      }, 1500);
    }
  }

  private startHelloPing() {
    // Initiator pings so the receiver can respond with hello if it joined first.
    this.signaling.send({ type: 'hello' }, 'control');
    this.helloInterval = setInterval(() => {
      if (!this.offerSent) {
        this.signaling.send({ type: 'hello' }, 'control');
      } else if (this.helloInterval) {
        clearInterval(this.helloInterval);
        this.helloInterval = null;
      }
    }, 1500);
  }

  private async sendOffer() {
    if (!this.pc || this.offerSent) return;
    this.offerSent = true;
    if (this.helloInterval) {
      clearInterval(this.helloInterval);
      this.helloInterval = null;
    }
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signaling.send({ type: 'offer', sdp: offer.sdp! }, 'offer');
  }

  private setupDataChannel(dc: RTCDataChannel) {
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      this.onDataChannelOpenCallback?.();
    };

    dc.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          const msg: DataChannelMessage = JSON.parse(event.data);
          this.onDataChannelMessageCallback?.(msg);
        } catch {
          // ignore
        }
      } else if (event.data instanceof ArrayBuffer) {
        // Binary chunk message
        this.onDataChannelMessageCallback?.({ type: 'chunk', binary: event.data } as any);
      }
    };

    dc.onclose = () => {
      this.onDataChannelCloseCallback?.();
    };

    dc.onerror = () => {
      this.onErrorCallback?.('Data channel error');
    };
  }

  private async handleSignalingMessage(msg: SignalMessage) {
    if (!this.pc) return;

    if (msg.type === 'hello' && this.isInitiator) {
      // A receiver is present — send/refresh the offer.
      await this.sendOffer();
    } else if (msg.type === 'offer' && !this.isInitiator) {
      await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: msg.sdp }));
      this.remoteDescriptionSet = true;
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.signaling.send({ type: 'answer', sdp: answer.sdp! }, 'answer');
      this.flushIceCandidates();
    } else if (msg.type === 'answer' && this.isInitiator) {
      await this.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: msg.sdp }));
      this.remoteDescriptionSet = true;
      this.flushIceCandidates();
    } else if (msg.type === 'ice') {
      if (this.remoteDescriptionSet) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } else {
        this.iceCandidatesQueue.push(msg.candidate);
      }
    }
  }

  private async flushIceCandidates() {
    if (!this.pc) return;
    for (const candidate of this.iceCandidatesQueue) {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
    this.iceCandidatesQueue = [];
  }

  send(msg: DataChannelMessage) {
    if (this.dc?.readyState === 'open') {
      this.dc.send(JSON.stringify(msg));
    }
  }

  sendBinary(data: ArrayBuffer) {
    if (this.dc?.readyState === 'open') {
      this.dc.send(data);
    }
  }

  get bufferedAmount() {
    return this.dc?.bufferedAmount ?? 0;
  }

  get dataChannel() {
    return this.dc;
  }

  onDataChannelOpen(cb: () => void) {
    this.onDataChannelOpenCallback = cb;
  }

  onDataChannelMessage(cb: (msg: DataChannelMessage) => void) {
    this.onDataChannelMessageCallback = cb;
  }

  onDataChannelClose(cb: () => void) {
    this.onDataChannelCloseCallback = cb;
  }

  onError(cb: (err: string) => void) {
    this.onErrorCallback = cb;
  }

  close() {
    if (this.helloInterval) {
      clearInterval(this.helloInterval);
      this.helloInterval = null;
    }
    this.dc?.close();
    this.pc?.close();
    this.dc = null;
    this.pc = null;
  }
}
