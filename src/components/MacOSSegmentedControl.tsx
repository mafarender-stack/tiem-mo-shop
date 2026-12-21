import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SegmentedOption {
  id: string;
  label: string;
}

interface MacOSSegmentedControlProps {
  options: SegmentedOption[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Authentic macOS Tahoe 26 Liquid Glass Segmented Control.
 * Supports both single-row and wrapped multi-line layouts using a
 * 2D GPU-translated active Cherry-Ruby lens + frosted hover lens.
 */
export function MacOSSegmentedControl({
  options,
  activeId,
  onChange,
  ariaLabel,
  size = 'md',
  className = '',
}: MacOSSegmentedControlProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [activeRect, setActiveRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    ready: boolean;
  }>({ x: 0, y: 0, w: 0, h: 0, ready: false });

  const [hoverRect, setHoverRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    visible: boolean;
  }>({ x: 0, y: 0, w: 0, h: 0, visible: false });

  const measureActive = () => {
    const btn = btnRefs.current[activeId];
    if (!btn) {
      setActiveRect((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    setActiveRect({
      x: btn.offsetLeft,
      y: btn.offsetTop,
      w: btn.offsetWidth,
      h: btn.offsetHeight,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measureActive();
  }, [activeId, options.length]);

  useEffect(() => {
    const onResize = () => measureActive();
    window.addEventListener('resize', onResize);
    const ro =
      wrapRef.current && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureActive())
        : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [activeId, options.length]);

  return (
    <div
      ref={wrapRef}
      className={`macos-seg macos-seg-${size} ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel}
      onMouseLeave={() => setHoverRect((prev) => ({ ...prev, visible: false }))}
    >
      <span
        className={`macos-seg-hover-lens ${hoverRect.visible ? 'is-visible' : ''}`}
        aria-hidden="true"
        style={{
          transform: `translate3d(${hoverRect.x}px, ${hoverRect.y}px, 0)`,
          width: `${hoverRect.w}px`,
          height: `${hoverRect.h}px`,
        }}
      />
      {activeRect.ready && (
        <span
          className="macos-seg-active-lens"
          aria-hidden="true"
          style={{
            transform: `translate3d(${activeRect.x}px, ${activeRect.y}px, 0)`,
            width: `${activeRect.w}px`,
            height: `${activeRect.h}px`,
          }}
        />
      )}
      {options.map((opt) => {
        const isActive = opt.id === activeId;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[opt.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`macos-seg-btn ${isActive ? 'is-active' : ''}`}
            onMouseEnter={(e) => {
              const t = e.currentTarget;
              setHoverRect({
                x: t.offsetLeft,
                y: t.offsetTop,
                w: t.offsetWidth,
                h: t.offsetHeight,
                visible: true,
              });
            }}
            onClick={() => onChange(opt.id)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
