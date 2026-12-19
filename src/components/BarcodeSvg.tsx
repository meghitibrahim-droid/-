import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
  className?: string;
}

export function BarcodeSvg({
  value,
  height = 42,
  width = 1.5,
  fontSize = 11,
  displayValue = true,
  className = '',
}: BarcodeSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !value) return;

    try {
      JsBarcode(svgEl, value, {
        format: 'CODE128',
        lineColor: '#0f172a',
        background: 'transparent',
        width,
        height,
        displayValue,
        fontSize,
        font: 'IBM Plex Mono, monospace',
        textMargin: 3,
        margin: 2,
      });
    } catch (error) {
      console.error('Barcode generation failed:', error);
    }
  }, [value, height, width, fontSize, displayValue]);

  return (
    <svg
      ref={svgRef}
      className={`max-w-full h-auto ${className}`}
      aria-label={`كود بار ${value}`}
    />
  );
}
