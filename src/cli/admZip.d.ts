declare module 'adm-zip' {
  class AdmZip {
    constructor(data?: Buffer);
    addFile(name: string, data: Buffer): void;
    toBuffer(): Buffer;
    getEntries(): {
      entryName: string;
      isDirectory: boolean;
      attr: number;
      header: { size: number };
      getData(): Buffer;
    }[];
  }
  export = AdmZip;
}
