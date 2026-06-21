import mqtt from 'mqtt';

// Omit that distributes over union members so each variant keeps its own props.
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

// Multiple public brokers — we try them in order until one connects.
const BROKER_URLS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export type SignalMessage =
  | { type: 'offer'; sdp: string; from: string }
  | { type: 'answer'; sdp: string; from: string }
  | { type: 'ice'; candidate: RTCIceCandidateInit; from: string }
  | { type: 'hello'; from: string }
  | { type: 'error'; message: string; from: string };

export class MqttSignaling {
  private client: mqtt.MqttClient | null = null;
  private roomId: string = '';
  private onMessageCallback: ((msg: SignalMessage) => void) | null = null;
  private onStatusCallback: ((status: string) => void) | null = null;
  private connected = false;
  public readonly selfId: string;

  constructor() {
    this.selfId = Math.random().toString(36).slice(2, 12);
  }

  onStatus(cb: (status: string) => void) {
    this.onStatusCallback = cb;
  }

  async connect(roomId: string): Promise<void> {
    this.roomId = roomId;
    // Try each broker in sequence until one succeeds.
    for (let i = 0; i < BROKER_URLS.length; i++) {
      const url = BROKER_URLS[i];
      this.onStatusCallback?.(`Connecting to signaling server (${i + 1}/${BROKER_URLS.length})...`);
      try {
        await this.tryConnect(url, roomId);
        this.onStatusCallback?.('Connected to signaling server');
        return;
      } catch {
        this.cleanup();
      }
    }
    throw new Error(
      'Could not reach any signaling server. Check your internet connection or firewall and try again.'
    );
  }

  private tryConnect(url: string, roomId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;

      const client = mqtt.connect(url, {
        clientId: `p2p_${this.selfId}`,
        reconnectPeriod: 0, // we handle fallback manually
        connectTimeout: 8000,
        clean: true,
        keepalive: 30,
      });
      this.client = client;

      const failTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Connection timed out'));
        }
      }, 9000);

      client.on('connect', () => {
        client.subscribe(`p2p/${roomId}/#`, { qos: 1 }, (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(failTimer);
          if (err) {
            reject(err);
          } else {
            this.connected = true;
            resolve();
          }
        });
      });

      client.on('message', (_topic, payload) => {
        try {
          const msg: SignalMessage = JSON.parse(payload.toString());
          // Ignore messages we sent ourselves.
          if (msg.from === this.selfId) return;
          this.onMessageCallback?.(msg);
        } catch {
          // ignore malformed messages
        }
      });

      client.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(failTimer);
          reject(err);
        }
      });

      client.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(failTimer);
          reject(new Error('Connection closed'));
        }
      });
    });
  }

  onMessage(callback: (msg: SignalMessage) => void) {
    this.onMessageCallback = callback;
  }

  send(
    msg: DistributiveOmit<SignalMessage, 'from'>,
    subtopic: 'offer' | 'answer' | 'ice' | 'control' = 'control'
  ) {
    if (!this.client || !this.connected) return;
    const full = { ...msg, from: this.selfId } as SignalMessage;
    this.client.publish(`p2p/${this.roomId}/${subtopic}`, JSON.stringify(full), {
      qos: 1,
      retain: false,
    });
  }

  private cleanup() {
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // ignore
      }
      this.client = null;
    }
    this.connected = false;
  }

  disconnect() {
    this.cleanup();
  }
}
