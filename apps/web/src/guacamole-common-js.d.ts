// Minimal typings for the parts of guacamole-common-js the viewer uses.
// The package ships a UMD `Guacamole` object (no bundled .d.ts).
declare module 'guacamole-common-js' {
  export interface MouseState {
    x: number;
    y: number;
  }

  export class WebSocketTunnel {
    constructor(tunnelURL: string);
    /** The socket closed abnormally; `code` is what the close reason starts with. */
    onerror: ((status: { code: number; message?: string }) => void) | null;
    /** 0 connecting, 1 open, 2 closed, 3 unstable. */
    onstatechange: ((state: number) => void) | null;
  }

  export class Display {
    getElement(): HTMLElement;
    scale(scale: number): void;
    getScale(): number;
    getWidth(): number;
    getHeight(): number;
    onresize: ((width: number, height: number) => void) | null;
  }

  export class Mouse {
    constructor(element: Element);
    onmousedown: ((state: MouseState) => void) | null;
    onmouseup: ((state: MouseState) => void) | null;
    onmousemove: ((state: MouseState) => void) | null;
  }

  export class Keyboard {
    constructor(element: Element | Document);
    onkeydown: ((keysym: number) => boolean | void) | null;
    onkeyup: ((keysym: number) => void) | null;
  }

  /** A status guacd attaches to an ack or an error; `code` 0 is success. */
  export class Status {
    constructor(code: number, message?: string);
    code: number;
    message: string;
    isError(): boolean;
  }

  /** A stream the server sends on (clipboard, file). */
  export class InputStream {
    index: number;
    onblob: ((data: string) => void) | null;
    onend: (() => void) | null;
    sendAck(message: string, code: number): void;
  }

  /** A stream the browser sends on (clipboard, file). */
  export class OutputStream {
    index: number;
    onack: ((status: Status) => void) | null;
    sendBlob(data: string): void;
    sendEnd(): void;
  }

  /** Collects an input stream into a Blob, acking every chunk. */
  export class BlobReader {
    constructor(stream: InputStream, mimetype: string);
    getLength(): number;
    getBlob(): Blob;
    onprogress: ((length: number) => void) | null;
    onend: (() => void) | null;
  }

  /** Sends a Blob in chunks, waiting for each ack before the next. */
  export class BlobWriter {
    constructor(stream: OutputStream);
    sendBlob(blob: Blob): void;
    sendEnd(): void;
    onack: ((status: Status) => void) | null;
    onprogress: ((blob: Blob, offset: number) => void) | null;
    oncomplete: ((blob: Blob) => void) | null;
    onerror: ((blob: Blob, offset: number, error: DOMException) => void) | null;
  }

  /** Reads a text stream (e.g. the remote clipboard) chunk by chunk. */
  export class StringReader {
    constructor(stream: InputStream);
    ontext: ((text: string) => void) | null;
    onend: (() => void) | null;
  }

  /** Writes text to an output stream (e.g. the remote clipboard). */
  export class StringWriter {
    constructor(stream: OutputStream);
    sendText(text: string): void;
    sendEnd(): void;
  }

  export class Client {
    constructor(tunnel: WebSocketTunnel);
    getDisplay(): Display;
    connect(data?: string): void;
    disconnect(): void;
    sendSize(width: number, height: number): void;
    sendMouseState(state: MouseState): void;
    sendKeyEvent(pressed: number, keysym: number): void;
    /** Open an outbound stream to set the remote clipboard. */
    createClipboardStream(mimetype: string): OutputStream;
    /** Open an outbound stream that guacd writes as a file onto the drive. */
    createFileStream(mimetype: string, filename: string): OutputStream;
    /** Open an outbound stream carrying the value of a connection parameter (`argv`). */
    createArgumentValueStream(mimetype: string, name: string): OutputStream;
    /** guacd needs these connection parameters before it can go on (`required`). */
    onrequired: ((parameters: string[]) => void) | null;
    onstatechange: ((state: number) => void) | null;
    onerror: ((status: { code: number; message: string }) => void) | null;
    onname: ((name: string) => void) | null;
    /** Fired when the remote clipboard changes (remote → local). */
    onclipboard: ((stream: InputStream, mimetype: string) => void) | null;
    /** The desktop sends a file (RDP: dropped into the drive's Download folder). */
    onfile: ((stream: InputStream, mimetype: string, filename: string) => void) | null;
    /** guacd exposes a filesystem — for RDP, the connection has a drive. */
    onfilesystem: ((object: unknown, name: string) => void) | null;
  }

  const Guacamole: {
    WebSocketTunnel: typeof WebSocketTunnel;
    Display: typeof Display;
    Mouse: typeof Mouse;
    Keyboard: typeof Keyboard;
    Client: typeof Client;
    StringReader: typeof StringReader;
    StringWriter: typeof StringWriter;
    InputStream: typeof InputStream;
    OutputStream: typeof OutputStream;
    BlobReader: typeof BlobReader;
    BlobWriter: typeof BlobWriter;
    Status: typeof Status;
  };
  export default Guacamole;
}
