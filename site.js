/*
 * Shared page behaviour, loaded on every page:
 * mobile menu, header shadow, scroll-reveal animations, back to top, footer year.
 * It is loaded in the <head> so the "js" class is set before the page paints.
 */
document.documentElement.classList.add('js');

(function () {
    'use strict';

    const REDUCED =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function ready(fn) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', fn);
        } else {
            fn();
        }
    }

    /* ---------- mobile menu ---------- */
    function setupMenu() {
        const toggle = document.getElementById('nav-toggle');
        const links = document.getElementById('nav-links');
        if (!toggle || !links) {
            return;
        }

        function closeMenu() {
            links.classList.remove('open');
            toggle.setAttribute('aria-expanded', 'false');
        }

        toggle.addEventListener('click', function () {
            const open = links.classList.toggle('open');
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        links.addEventListener('click', function (e) {
            if (e.target.closest('a')) {
                closeMenu();
            }
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                closeMenu();
            }
        });
    }

    /* ---------- header shadow once the page is scrolled ---------- */
    function setupHeaderShadow() {
        const header = document.querySelector('header.nav');
        if (!header) {
            return;
        }
        function update() {
            header.classList.toggle('scrolled', window.scrollY > 8);
        }
        window.addEventListener('scroll', update, { passive: true });
        update();
    }

    /* ---------- back to top ---------- */
    function setupBackToTop() {
        document.querySelectorAll('a[href="#top"]').forEach(function (a) {
            a.addEventListener('click', function (e) {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
            });
        });
    }

    /* ---------- scroll-reveal ---------- */
    // Only things that start below the fold are hidden, so nothing flashes on load.
    const REVEAL = [
        '.band .sec-title',
        '.band .sec-sub',
        '.band .card',
        '.band .faq-item',
        '.band .method-grid > *',
        '.band .grid4 > *',
        '.cta-in',
        '.saved-sec .wrap > *',
        '.site-foot .foot-grid > *',
    ].join(',');

    function setupReveal() {
        if (REDUCED || !('IntersectionObserver' in window)) {
            return;
        }
        const observer = new IntersectionObserver(
            function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        const node = entry.target;
                        node.classList.add('in');
                        observer.unobserve(node);
                        // Once it has faded in, hand the element back to its normal hover styles
                        setTimeout(function () {
                            node.classList.remove('reveal', 'in');
                            node.style.transitionDelay = '';
                        }, 1300);
                    }
                });
            },
            { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }
        );

        document.querySelectorAll(REVEAL).forEach(function (node) {
            if (node.getBoundingClientRect().top < window.innerHeight * 0.95) {
                return;
            }
            const siblings = node.parentElement ? node.parentElement.children : [];
            const index = Array.prototype.indexOf.call(siblings, node);
            node.style.transitionDelay = Math.min(index, 6) * 70 + 'ms';
            node.classList.add('reveal');
            observer.observe(node);
        });
    }

    /* ---------- footer year ---------- */
    function setupYear() {
        const year = document.getElementById('year');
        if (year) {
            year.textContent = new Date().getFullYear();
        }
    }

    ready(function () {
        setupMenu();
        setupHeaderShadow();
        setupBackToTop();
        setupReveal();
        setupYear();
    });
})();
