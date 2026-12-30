import type { Int, Range } from "@lightstart/prove";

type Side = Range<0, 10000>;

class Box {
  width: Side = 0;
  height: Side = 0;
  label = "";
  area(): Int {
    return this.width * this.height;
  }
}

/** @proven */
export const areaOf = (width: Side, height: Side): Range<0, 100000000> => width * height;

/** @proven */
export const boxArea = (box: Box): Int => box.width * box.height;

/** @proven */
export const titled = ({ size = 10, label = "none" }: { size?: Range<1, 50>; label?: string }): string => `${label}: ${size * 2}`;

/** @proven */
export const byteAt = (bytes: Uint8Array, at: Int): Range<-1, 255> => bytes[at] ?? -1;

/** @proven */
export const named = (point: { x: Range<-5, 5> } & { name: string }): string => `${point.name} ${point.x + 1}`;
