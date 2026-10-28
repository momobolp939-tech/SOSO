/**
 * SplitPane Component - Resizable split layout
 */

import { useRef, useState, useEffect, useCallback } from 'react';
import { GripVertical, Maximize2, Minimize2 } from 'lucide-react';

interface SplitPaneProps {
  children: [React.ReactNode, React.ReactNode];
  /** Initial ratio (0-1) for left panel */
  defaultRatio?: number;
  /** Minimum ratio for left panel */
  minRatio?: number;
  /** Maximum ratio for left panel */
  maxRatio?: number;
  /** Orientation */
  orientation?: 'horizontal' | 'vertical';
  /** Callback when drag ends */
  onDragEnd?: (ratio: number) => void;
  /** CSS className */
  className?: string;
}

export function SplitPane({
  children,
  defaultRatio = 0.35,
  minRatio = 0.15,
  maxRatio = 0.85,
  orientation = 'horizontal',
  onDragEnd,
  className = '',
}: SplitPaneProps) {
  const [ratio, setRatio] = useState(defaultRatio);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);

  // Clamp ratio
  const clampRatio = useCallback((r: number) => {
    return Math.max(minRatio, Math.min(maxRatio, r));
  }, [minRatio, maxRatio]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = orientation === 'horizontal' ? 'col-resize' : 'row-resize';
  }, [orientation]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !containerRef.current) return;
    
    const rect = containerRef.current.getBoundingClientRect();
    let newRatio;
    
    if (orientation === 'horizontal') {
      newRatio = (e.clientX - rect.left) / rect.width;
    } else {
      newRatio = (e.clientY - rect.top) / rect.height;
    }
    
    setRatio(clampRatio(newRatio));
  }, [isDragging, orientation, clampRatio]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    onDragEnd?.(ratio);
  }, [ratio, onDragEnd]);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove]);

  const [leftChild, rightChild] = children;

  const containerStyle = {
    display: 'flex',
    flexDirection: orientation === 'horizontal' ? 'row' : 'column',
    width: '100%',
    height: '100%',
  } as React.CSSProperties;

  const leftStyle = {
    flex: `0 0 ${ratio * 100}%`,
    minWidth: orientation === 'horizontal' ? 0 : undefined,
    minHeight: orientation === 'vertical' ? 0 : undefined,
    overflow: 'hidden',
  } as React.CSSProperties;

  const rightStyle = {
    flex: '1 1 auto',
    minWidth: orientation === 'horizontal' ? 0 : undefined,
    minHeight: orientation === 'vertical' ? 0 : undefined,
    overflow: 'hidden',
  } as React.CSSProperties;

  const gutterStyle = {
    width: orientation === 'horizontal' ? '8px' : '100%',
    height: orientation === 'vertical' ? '8px' : '100%',
    cursor: orientation === 'horizontal' ? 'col-resize' : 'row-resize',
    background: 'transparent',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'background 0.15s ease',
  } as React.CSSProperties;

  return (
    <div
      ref={containerRef}
      className={`split-pane ${className}`}
      style={containerStyle}
      onMouseDown={handleMouseDown}
    >
      <div ref={leftRef} style={leftStyle} className="split-pane-left">
        {leftChild}
      </div>
      
      <div
        style={gutterStyle}
        className={`split-pane-gutter ${isDragging ? 'dragging' : ''}`}
        onMouseDown={handleMouseDown}
        role="separator"
        aria-orientation={orientation}
        aria-valuemin={minRatio * 100}
        aria-valuemax={maxRatio * 100}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        onKeyDown={(e) => {
          const step = 0.02;
          if (e.key === 'ArrowLeft' && orientation === 'horizontal') {
            setRatio(r => clampRatio(r - step));
            e.preventDefault();
          } else if (e.key === 'ArrowRight' && orientation === 'horizontal') {
            setRatio(r => clampRatio(r + step));
            e.preventDefault();
          } else if (e.key === 'ArrowUp' && orientation === 'vertical') {
            setRatio(r => clampRatio(r - step));
            e.preventDefault();
          } else if (e.key === 'ArrowDown' && orientation === 'vertical') {
            setRatio(r => clampRatio(r + step));
            e.preventDefault();
          }
        }}
      >
        <div className="grip">
          <GripVertical size={20} className="text-[color:var(--accent)]/50 hover:text-[color:var(--accent)]" />
        </div>
      </div>
      
      <div style={rightStyle} className="split-pane-right">
        {rightChild}
      </div>
    </div>
  );
}