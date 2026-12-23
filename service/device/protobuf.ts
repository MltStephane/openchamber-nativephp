/** The few protobuf wire rules the emulator messages need: varints and length-delimited fields. */

const VARINT = 0;
const FIXED64 = 1;
const BYTES = 2;
const FIXED32 = 5;

const varint = (value: number): Buffer => {
  const bytes: number[] = [];
  let rest = BigInt.asUintN(64, BigInt(value));
  while (rest > 127n) { bytes.push(Number(rest & 127n) | 128); rest >>= 7n; }
  bytes.push(Number(rest));
  return Buffer.from(bytes);
};

/** Zero is the protobuf default and is left out, as the official encoders do. */
export const intField = (field: number, value: number): Buffer =>
  value === 0 ? Buffer.alloc(0) : Buffer.concat([varint((field << 3) | VARINT), varint(value)]);

export const bytesField = (field: number, value: Buffer | string): Buffer => {
  const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
  return Buffer.concat([varint((field << 3) | BYTES), varint(bytes.length), bytes]);
};

export type Fields = Map<number, number | Buffer>;

/** Last value of each field. Unknown fields are kept, fixed-width ones are skipped. */
export const readFields = (message: Buffer): Fields => {
  const fields: Fields = new Map();
  let at = 0;
  const next = (): number => {
    let value = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const byte = message[at++];
      if (byte === undefined || shift > 63n) throw new Error('Truncated protobuf message');
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return Number(value);
    }
  };
  while (at < message.length) {
    const tag = next();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (wire === VARINT) fields.set(field, next());
    else if (wire === BYTES) {
      const length = next();
      if (at + length > message.length) throw new Error('Truncated protobuf message');
      fields.set(field, message.subarray(at, at + length));
      at += length;
    } else if (wire === FIXED64) at += 8;
    else if (wire === FIXED32) at += 4;
    else throw new Error(`Unsupported protobuf wire type ${wire}`);
  }
  return fields;
};
