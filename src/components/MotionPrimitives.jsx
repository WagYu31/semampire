import { useRef, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';

const EDITORIAL_EASE = [0.22, 1, 0.36, 1];

/**
 * Top Flame-Orange scroll progress indicator driven by Framer Motion spring physics.
 */
export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  return <motion.div className="sm-scroll-progress" style={{ scaleX }} aria-hidden="true" />;
}

/**
 * Smooth editorial Page Transition wrapper (used inside AnimatePresence mode="wait").
 */
export function PageTransition({ children, routeKey }) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div key={routeKey}>{children}</div>;
  }

  return (
    <motion.div
      key={routeKey}
      className="sm-page-transition"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.36, ease: EDITORIAL_EASE }}
    >
      <motion.div
        className="sm-page-curtain"
        aria-hidden="true"
        initial={{ scaleX: 1, opacity: 1 }}
        animate={{ scaleX: 0, opacity: 0 }}
        transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
      />
      {children}
    </motion.div>
  );
}

/**
 * Masking Text Animation:
 * Reveals each line/word cleanly from behind an overflow-hidden baseline mask.
 */
export function MaskedText({
  text,
  as = 'h1',
  className = '',
  id,
  delay = 0,
  stagger = 0.045,
  inView = false,
  highlightWords = [],
}) {
  const prefersReduced = useReducedMotion();
  const words = String(text).split(' ');
  const highlightSet = new Set(highlightWords.map((w) => w.toLowerCase()));
  const Tag = as;

  if (prefersReduced) {
    return (
      <Tag id={id} className={className}>
        {words.map((word, idx) => {
          const clean = word.replace(/[.,!?]/g, '').toLowerCase();
          const isAccent = highlightSet.has(clean);
          return (
            <span key={`${word}-${idx}`} className={isAccent ? 'sm-text-accent' : undefined}>
              {word}
              {idx < words.length - 1 ? ' ' : ''}
            </span>
          );
        })}
      </Tag>
    );
  }

  const MotionTag = motion[as] || motion.h2;
  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        delayChildren: delay,
        staggerChildren: stagger,
      },
    },
  };
  const wordVariants = {
    hidden: { y: '112%', opacity: 0.001 },
    visible: {
      y: '0%',
      opacity: 1,
      transition: { duration: 0.62, ease: EDITORIAL_EASE },
    },
  };

  const triggerProps = inView
    ? {
        initial: 'hidden',
        whileInView: 'visible',
        viewport: { once: true, amount: 'some' },
      }
    : {
        initial: 'hidden',
        animate: 'visible',
      };

  return (
    <MotionTag id={id} className={className} variants={containerVariants} {...triggerProps}>
      {words.map((word, idx) => {
        const clean = word.replace(/[.,!?]/g, '').toLowerCase();
        const isAccent = highlightSet.has(clean);
        return (
          <span key={`${word}-${idx}`} className="sm-mask-clip">
            <motion.span
              className={`sm-mask-word${isAccent ? ' sm-text-accent' : ''}`}
              variants={wordVariants}
            >
              {word}
            </motion.span>
            {idx < words.length - 1 ? '\u00A0' : ''}
          </span>
        );
      })}
    </MotionTag>
  );
}

/**
 * Scroll-driven Image Parallax frame using Framer Motion useScroll + useTransform.
 */
export function ParallaxImage({
  src,
  alt,
  width,
  height,
  className = '',
  imgClassName = '',
  intensity = 10,
  priority = false,
  children,
}) {
  const frameRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: frameRef,
    offset: ['start end', 'end start'],
  });

  const y = useTransform(scrollYProgress, [0, 1], [`-${intensity}%`, `${intensity}%`]);
  const scale = useTransform(scrollYProgress, [0, 0.5, 1], [1.14, 1.07, 1.02]);

  return (
    <div ref={frameRef} className={`sm-parallax-frame ${className}`.trim()}>
      <motion.img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        className={`sm-parallax-img ${imgClassName}`.trim()}
        style={prefersReduced ? undefined : { y, scale }}
      />
      {children}
    </div>
  );
}

/**
 * 21st.dev / Depth UI Interactive 3D Card:
 * Pointer-tracked 3D perspective tilt + dynamic Flame-Orange radial spotlight.
 */
export function DepthCard({ children, className = '', as = 'article', tilt = 7 }) {
  const cardRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const springX = useSpring(rotateX, { stiffness: 220, damping: 22 });
  const springY = useSpring(rotateY, { stiffness: 220, damping: 22 });

  const handlePointerMove = (e) => {
    if (prefersReduced || e.pointerType === 'touch') return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
    rotateY.set((px - 0.5) * tilt * 2);
    rotateX.set((0.5 - py) * tilt * 2);
    el.style.setProperty('--spot-x', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--spot-y', `${(py * 100).toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    rotateX.set(0);
    rotateY.set(0);
  };

  const MotionTag = motion[as] || motion.article;

  return (
    <MotionTag
      ref={cardRef}
      className={`sm-depth-card ${className}`.trim()}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={
        prefersReduced
          ? undefined
          : {
              rotateX: springX,
              rotateY: springY,
              transformPerspective: 1000,
              transformStyle: 'preserve-3d',
            }
      }
      initial={prefersReduced ? false : { opacity: 0, y: 26 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: 0.58, ease: EDITORIAL_EASE }}
    >
      <span className="sm-depth-card__glow" aria-hidden="true" />
      {children}
    </MotionTag>
  );
}

/**
 * Scroll-driven Depth Scale Container:
 * Gently expands from recessed depth into crisp foreground focus as it scrolls in.
 */
export function ScrollDepthReveal({ children, className = '' }) {
  const ref = useRef(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'center center'],
  });

  const scale = useTransform(scrollYProgress, [0, 1], [0.94, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [34, 0]);
  const opacity = useTransform(scrollYProgress, [0, 0.45, 1], [0.55, 0.92, 1]);

  return (
    <motion.div
      ref={ref}
      className={className}
      style={prefersReduced ? undefined : { scale, y, opacity }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Scroll-interactive kinetic street ticker with accessible Pause/Play toggle (WCAG 2.2.2).
 */
export function ScrollTicker({ items }) {
  const containerRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const [paused, setPaused] = useState(false);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });

  const x = useTransform(scrollYProgress, [0, 1], ['0%', '-16%']);

  return (
    <div ref={containerRef} className="sm-ticker" aria-label="Sorotan Semampire">
      <div className="sm-ticker__viewport">
        <motion.div
          className={`sm-ticker__track${paused ? ' sm-ticker__track--paused' : ''}`}
          style={prefersReduced || paused ? undefined : { x }}
        >
          {[0, 1].map((copy) => (
            <div key={copy} className="sm-ticker__group" aria-hidden={copy === 1 ? 'true' : undefined}>
              {items.map((label) => (
                <span key={`${copy}-${label}`} className="sm-ticker__item">
                  <span className="sm-ticker__dot" aria-hidden="true" />
                  {label}
                </span>
              ))}
            </div>
          ))}
        </motion.div>
      </div>
      <button
        type="button"
        className="sm-ticker__toggle"
        onClick={() => setPaused((p) => !p)}
      >
        {paused ? 'Play' : 'Pause'}
      </button>
    </div>
  );
}
