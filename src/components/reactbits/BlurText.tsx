import React, { useEffect, useState } from 'react';

export interface BlurTextProps {
  text: string;
  delay?: number;
  animateBy?: 'words' | 'chars';
  direction?: 'top' | 'bottom';
  className?: string;
}

export const BlurText: React.FC<BlurTextProps> = ({
  text,
  delay = 55,
  animateBy = 'words',
  direction = 'top',
  className = '',
}) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const elements = animateBy === 'words' ? text.split(' ') : text.split('');
  const yStart = direction === 'top' ? '-10px' : '10px';

  return (
    <span className={`inline-flex flex-wrap ${className}`}>
      {elements.map((segment, index) => (
        <span
          key={`${segment}-${index}`}
          className="inline-block transition-[transform,opacity] duration-500 ease-out"
          style={{
            opacity: visible ? 1 : 0,
            transform: visible ? 'translate3d(0, 0, 0)' : `translate3d(0, ${yStart}, 0)`,
            transitionDelay: `${index * delay}ms`,
          }}
        >
          {segment}
          {animateBy === 'words' && index < elements.length - 1 ? '\u00A0' : ''}
        </span>
      ))}
    </span>
  );
};

export default BlurText;
