"use client";
import { X } from "lucide-react";

export default function Sheet({
  title,
  onClose,
  children,
  tall = false,
  closeX = false,
}: {
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
  tall?: boolean;
  closeX?: boolean;
}) {
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className={`sheet${tall ? " tall" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <span className="sheet-handle" aria-hidden />
        {closeX ? <button type="button" className="sheet-x" onClick={onClose} aria-label="Close"><X size={20} strokeWidth={2} aria-hidden /></button> : null}
        {title ? <h3>{title}</h3> : null}
        {children}
      </div>
    </div>
  );
}
