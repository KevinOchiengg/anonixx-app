"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { fillsFrame } from "@/lib/mediaFit";

/** A feed photo: fills the slide when it's phone-shaped, otherwise shown whole over its own blur. */
export default function FitImage({ src, alt, priority }: { src: string; alt: string; priority?: boolean }) {
  const [fill, setFill] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const size = useRef<[number, number] | null>(null);

  // Off-screen slides skip layout and can measure 0: checked again whenever the frame resizes.
  const refit = () => {
    const f = box.current;
    if (!size.current || !f?.clientWidth || !f.clientHeight) return;
    setFill(fillsFrame(size.current[0], size.current[1], f));
  };
  const refitRef = useRef(refit);
  refitRef.current = refit;
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(() => refitRef.current());
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} className={`fit${fill ? " fill" : ""}`}>
      {fill ? null : <Image className="fit-blur" src={src} alt="" width={64} height={80} aria-hidden />}
      <Image
        src={src}
        alt={alt}
        width={1080}
        height={1350}
        sizes="100vw"
        priority={priority}
        onLoad={(e) => {
          size.current = [e.currentTarget.naturalWidth, e.currentTarget.naturalHeight];
          refit();
        }}
      />
    </div>
  );
}
