/** Direct connections between the browsers of a lobby. The lobby service only carries the first messages. */

/** Public servers that tell each computer its own address on the internet. They see no game data. */
const HELPERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/** Milliseconds to look for ways to reach the other computer, and to give up on a connection. */
const SEARCH = 1500;
const PATIENCE = 20_000;

interface Peer {
  readonly link: RTCPeerConnection;
  channel: RTCDataChannel | null;
  readonly since: number;
}

export class Mesh {
  private readonly peers = new Map<string, Peer>();

  constructor(
    private readonly tell: (to: string, data: string) => void,
    private readonly hear: (from: string, data: unknown) => void,
    private readonly changed: () => void,
  ) {}

  /** Connects to these players, and leaves all others. */
  sync(me: string, others: readonly string[]): void {
    for (const id of this.peers.keys()) if (!others.includes(id)) this.drop(id);
    for (const id of others) {
      const peer = this.peers.get(id);
      const stuck = peer && peer.channel?.readyState !== 'open' && Date.now() - peer.since > PATIENCE;
      if (peer && (stuck || ['failed', 'closed'].includes(peer.link.connectionState))) this.drop(id);
      // One of the two makes the call, so they do not both speak at once.
      if (!this.peers.has(id) && me < id) void this.call(id);
    }
  }

  async signal(from: string, data: string): Promise<void> {
    try {
      const message = JSON.parse(data) as RTCSessionDescriptionInit;
      if (message.type === 'answer') {
        await this.peers.get(from)?.link.setRemoteDescription(message);
        return;
      }
      if (message.type !== 'offer') return;
      const peer = this.open(from);
      peer.link.ondatachannel = ({ channel }) => this.use(from, peer, channel);
      await peer.link.setRemoteDescription(message);
      await peer.link.setLocalDescription();
      await this.send(from, peer);
    } catch (error) {
      console.warn('A player could not be reached', error);
      this.drop(from);
    }
  }

  /** Sends to everybody. A lost message is not sent again: the next one is newer. */
  broadcast(data: ArrayBuffer): void {
    for (const { channel } of this.peers.values()) if (channel?.readyState === 'open' && channel.bufferedAmount < 4000) channel.send(data);
  }

  get linked(): string[] {
    return [...this.peers].filter(([, p]) => p.channel?.readyState === 'open').map(([id]) => id);
  }

  close(): void {
    for (const id of [...this.peers.keys()]) this.drop(id);
  }

  private async call(id: string): Promise<void> {
    try {
      const peer = this.open(id);
      this.use(id, peer, peer.link.createDataChannel('race', { ordered: false, maxRetransmits: 0 }));
      await peer.link.setLocalDescription();
      await this.send(id, peer);
    } catch (error) {
      console.warn('A player could not be called', error);
      this.drop(id);
    }
  }

  private open(id: string): Peer {
    this.drop(id);
    const peer: Peer = { link: new RTCPeerConnection({ iceServers: HELPERS }), channel: null, since: Date.now() };
    this.peers.set(id, peer);
    return peer;
  }

  private use(id: string, peer: Peer, channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer';
    channel.onmessage = ({ data }) => this.hear(id, data);
    channel.onopen = channel.onclose = () => this.changed();
    peer.channel = channel;
  }

  /** Sends the description once it lists the ways to get here. */
  private async send(id: string, { link }: Peer): Promise<void> {
    await new Promise<void>((done) => {
      if (link.iceGatheringState === 'complete') return done();
      link.addEventListener('icegatheringstatechange', () => {
        if (link.iceGatheringState === 'complete') done();
      });
      setTimeout(done, SEARCH);
    });
    if (this.peers.get(id)?.link === link && link.localDescription) this.tell(id, JSON.stringify(link.localDescription));
  }

  private drop(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.link.close();
    this.changed();
  }
}
