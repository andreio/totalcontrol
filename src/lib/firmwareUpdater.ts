import { CONTROLLER_FIRMWARE_UPDATE_ACK_CODE } from "@/consts";
import { toBytesInt16, toBytesInt32 } from "./utils";

const BAUD_RATE = 999999999;
const BUFFER_SIZE = 4096;

export class FirmwareUpdater {
  private port: SerialPort | undefined;
  private writer:
    | WritableStreamDefaultWriter<Uint8Array<ArrayBufferLike>>
    | undefined;
  private reader:
    | ReadableStreamDefaultReader<Uint8Array<ArrayBufferLike>>
    | undefined;
  private iterations = 0;
  private iterationIndex = 0;
  private fileBuffer: ArrayBuffer = new ArrayBuffer();
  constructor() {}
  private async connect() {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: BAUD_RATE, bufferSize: BUFFER_SIZE });
    this.writer = this.port.writable?.getWriter();
    this.reader = this.port.readable?.getReader();
    console.log(this.writer);
    console.log(this.reader);
  }

  private getSliceIndexes() {
    const index = this.iterationIndex * BUFFER_SIZE;
    return [index, index + BUFFER_SIZE];
  }

  private async listenToStatusChange() {
    while (true) {
      const response = await this.reader?.read();
      if (!response?.value) {
        return;
      }

      for (let i = 0; i < response.value.length; i++) {
        switch (response.value.at(i)) {
          case CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_UPDATING_FIRMWARE:
            this.writeChunk();
            break;
          case CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_FIRMWARE_READY:
            this.close();
        }
      }
    }
  }

  private async writeChunk() {
    const chunk = new Uint8Array(
      this.fileBuffer.slice(...this.getSliceIndexes())
    );
    const chunkSize = toBytesInt16(chunk.byteLength);
    this.writer?.write(chunkSize);
    this.writer?.write(chunk);
    this.iterationIndex++;
  }

  public async writeFilesize() {
    const filesize = toBytesInt32(this.fileBuffer.byteLength);
    this.writer?.write(filesize);
  }

  public async upload(fileBuffer: ArrayBuffer) {
    this.fileBuffer = fileBuffer;
    this.iterations = Math.ceil(this.fileBuffer.byteLength / BUFFER_SIZE);
    this.iterationIndex = 0;
    await this.connect();
    this.listenToStatusChange();
    this.writeFilesize();
  }

  public done(): boolean {
    return this.iterationIndex >= this.iterations;
  }

  async close() {
    this.fileBuffer = new ArrayBuffer();
    this.writer?.releaseLock();
    this.reader?.releaseLock();
    await this.port?.close();
  }
}
