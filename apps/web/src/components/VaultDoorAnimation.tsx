import React from 'react';
import { motion } from 'framer-motion';

export const VaultDoorAnimation: React.FC<{ unlocked?: boolean; size?: number }> = ({
  unlocked = false,
  size = 200,
}) => {
  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <div
        className="absolute inset-4 rounded-full blur-2xl opacity-50 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle, rgba(45,212,191,0.32) 0%, rgba(139,92,246,0.16) 55%, transparent 75%)',
        }}
      />
      <motion.svg
        viewBox="0 0 200 200"
        width={size}
        height={size}
        className="relative z-10"
        initial={false}
        animate={{ rotate: unlocked ? 90 : 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <circle
          cx="100"
          cy="100"
          r="86"
          fill="var(--surface)"
          stroke="var(--line)"
          strokeWidth="2"
        />
        <motion.circle
          cx="100"
          cy="100"
          r="72"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeDasharray="10 8"
          animate={{ rotate: unlocked ? -120 : 360 }}
          transition={{
            duration: unlocked ? 0.8 : 40,
            repeat: unlocked ? 0 : Infinity,
            ease: 'linear',
          }}
          style={{ transformOrigin: '100px 100px' }}
        />
        <circle
          cx="100"
          cy="100"
          r="52"
          fill="var(--raised)"
          stroke="var(--line)"
          strokeWidth="2"
        />
        {/* Locking bolts */}
        {[0, 90, 180, 270].map((deg) => (
          <motion.rect
            key={deg}
            x="96"
            y="24"
            width="8"
            height="16"
            rx="3"
            fill={unlocked ? 'var(--accent)' : 'var(--brass)'}
            style={{ transformOrigin: '100px 100px', rotate: deg }}
            animate={{ y: unlocked ? 18 : 24 }}
            transition={{ duration: 0.4 }}
          />
        ))}
        {/* Keyhole */}
        <circle cx="100" cy="92" r="10" fill="var(--accent)" />
        <path d="M95 98 L105 98 L108 122 L92 122 Z" fill="var(--accent)" />
      </motion.svg>
    </div>
  );
};
