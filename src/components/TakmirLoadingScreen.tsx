import { motion } from 'motion/react';
import { TextShimmerWave } from './TextShimmerWave.tsx';

export function TakmirLoadingScreen() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 select-none">
      <div className="flex flex-col items-center gap-5 text-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{
            opacity: [0.85, 1, 0.85],
            scale: [0.98, 1.03, 0.98],
          }}
          transition={{
            duration: 2.2,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="flex items-center justify-center"
        >
          <img
            src="/assets/mpr-logo-green.png"
            alt="Logo Masjid Pogung Raya"
            className="h-24 w-auto object-contain"
          />
        </motion.div>

        <TextShimmerWave
          as="p"
          className="text-sm sm:text-base font-medium tracking-tight"
          duration={1.4}
          spread={1.15}
          baseColor="#64748b"
          shimmerColor="#047857"
        >
          Memuat Aplikasi TakmirLog MPR New Regime..
        </TextShimmerWave>
      </div>
    </div>
  );
}
