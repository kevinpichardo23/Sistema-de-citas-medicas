/* Comportamiento general, navegación, animaciones e interacciones visuales. */
document.addEventListener('DOMContentLoaded', function () {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const THEME_KEY = 'vida_plena_theme';
    const themeToggle = document.getElementById('publicThemeToggle');

    const TOKEN_KEY = 'vida_plena_token';
    const SESSION_KEY = 'vida_plena_session_token';
    const publicAuthLink = document.getElementById('publicAuthLink');
    const mobilePublicAuthLink = document.getElementById('mobilePublicAuthLink');

    function storedSessionToken() {
        return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(SESSION_KEY) || '';
    }

    function paintPublicAuth(authenticated, user = null) {
        const links = [publicAuthLink, mobilePublicAuthLink].filter(Boolean);
        links.forEach(function (link) {
            const icon = link.querySelector('i');
            const label = link.querySelector('span');
            link.href = authenticated ? 'admin.html' : 'login.html';
            link.classList.toggle('session-active', authenticated);
            if (icon) icon.className = `fa-solid ${authenticated ? 'fa-table-columns' : 'fa-right-to-bracket'}`;
            if (label) label.textContent = authenticated ? 'Ir al panel' : 'Iniciar sesión';
            const fullName = user ? `${user.nombres || ''} ${user.apellidos || ''}`.trim() : '';
            link.title = authenticated && fullName ? `Sesión activa: ${fullName}` : (authenticated ? 'Volver al panel administrativo' : 'Iniciar sesión');
            link.setAttribute('aria-label', link.title);
        });
    }

    async function refreshPublicAuth() {
        const sessionToken = storedSessionToken();
        if (!sessionToken) {
            paintPublicAuth(false);
            return;
        }

        // Refleja la sesión de inmediato y luego la confirma con el servidor.
        paintPublicAuth(true);
        try {
            const response = await fetch('/api/auth/me', {
                headers: { Authorization: `Bearer ${sessionToken}` },
                cache: 'no-store'
            });
            if (response.ok) {
                const user = await response.json().catch(() => null);
                paintPublicAuth(true, user);
                return;
            }
            if (response.status === 401 || response.status === 403) {
                localStorage.removeItem(TOKEN_KEY);
                sessionStorage.removeItem(SESSION_KEY);
                paintPublicAuth(false);
            }
        } catch (_) {
            // Si el backend está temporalmente fuera de línea, no se destruye una sesión local válida.
        }
    }

    function applyPublicTheme(theme, persist = false) {
        const safeTheme = theme === 'dark' ? 'dark' : 'light';
        document.documentElement.dataset.theme = safeTheme;
        if (persist) localStorage.setItem(THEME_KEY, safeTheme);
        if (themeToggle) {
            const dark = safeTheme === 'dark';
            themeToggle.innerHTML = `<i class="fa-solid ${dark ? 'fa-sun' : 'fa-moon'}"></i>`;
            themeToggle.setAttribute('aria-label', dark ? 'Activar modo claro' : 'Activar modo oscuro');
            themeToggle.title = dark ? 'Activar modo claro' : 'Activar modo oscuro';
        }
    }

    applyPublicTheme(document.documentElement.dataset.theme || 'light');
    refreshPublicAuth();
    window.addEventListener('pageshow', refreshPublicAuth);
    window.addEventListener('storage', function (event) {
        if (event.key === TOKEN_KEY || event.key === SESSION_KEY) refreshPublicAuth();
    });
    themeToggle?.addEventListener('click', function () {
        applyPublicTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
    });

    const anioSpan = document.getElementById('anio');
    if (anioSpan) anioSpan.textContent = new Date().getFullYear();

    const header = document.getElementById('header');
    const hamburger = document.getElementById('hamburger');
    const navLinks = document.getElementById('navLinks');
    const backToTop = document.getElementById('backToTop');
    const scrollProgress = document.getElementById('scrollProgress');

    if (hamburger && navLinks) {
        hamburger.addEventListener('click', function () {
            const abierto = navLinks.classList.toggle('open');
            hamburger.classList.toggle('active', abierto);
            hamburger.setAttribute('aria-expanded', String(abierto));
        });

        navLinks.querySelectorAll('.nav-link').forEach(function (link) {
            link.addEventListener('click', function () {
                navLinks.classList.remove('open');
                hamburger.classList.remove('active');
                hamburger.setAttribute('aria-expanded', 'false');
            });
        });
    }

    const secciones = document.querySelectorAll('main section[id]');
    const enlacesNav = document.querySelectorAll('.nav-link');

    function actualizarScroll() {
        const y = window.scrollY;
        if (header) header.classList.toggle('scrolled', y > 60);
        if (backToTop) backToTop.classList.toggle('show', y > 480);

        if (scrollProgress) {
            const altura = document.documentElement.scrollHeight - window.innerHeight;
            scrollProgress.style.width = `${altura > 0 ? (y / altura) * 100 : 0}%`;
        }

        let actual = 'inicio';
        secciones.forEach(function (seccion) {
            if (y >= seccion.offsetTop - 150) actual = seccion.id;
        });
        enlacesNav.forEach(function (enlace) {
            enlace.classList.toggle('active', enlace.getAttribute('href') === `#${actual}`);
        });
    }

    actualizarScroll();
    window.addEventListener('scroll', actualizarScroll, { passive: true });

    if (backToTop) {
        backToTop.addEventListener('click', function () {
            window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
        });
    }

    const elementosReveal = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window && !prefersReducedMotion) {
        const observador = new IntersectionObserver(function (entradas) {
            entradas.forEach(function (entrada) {
                if (entrada.isIntersecting) {
                    entrada.target.classList.add('is-visible');
                    observador.unobserve(entrada.target);
                }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -35px 0px' });
        elementosReveal.forEach(el => observador.observe(el));
    } else {
        elementosReveal.forEach(el => el.classList.add('is-visible'));
    }

    const contadores = document.querySelectorAll('.stat-number');
    function animarContador(elemento) {
        const meta = Number.parseInt(elemento.dataset.target || '0', 10);
        const sufijo = elemento.dataset.suffix || '';
        const duracion = 1500;
        const inicio = performance.now();
        function paso(ahora) {
            const progresoLineal = Math.min((ahora - inicio) / duracion, 1);
            const progreso = 1 - Math.pow(1 - progresoLineal, 3);
            elemento.textContent = `${Math.floor(progreso * meta)}${sufijo}`;
            if (progresoLineal < 1) requestAnimationFrame(paso);
        }
        requestAnimationFrame(paso);
    }

    if ('IntersectionObserver' in window) {
        const observadorContadores = new IntersectionObserver(function (entradas) {
            entradas.forEach(function (entrada) {
                if (entrada.isIntersecting) {
                    animarContador(entrada.target);
                    observadorContadores.unobserve(entrada.target);
                }
            });
        }, { threshold: .45 });
        contadores.forEach(contador => observadorContadores.observe(contador));
    } else {
        contadores.forEach(animarContador);
    }

    /* Parallax ligero en las tarjetas del hero. */
    const hero = document.getElementById('inicio');
    const dashboard = document.getElementById('heroDashboard');
    if (hero && dashboard && !prefersReducedMotion && window.matchMedia('(pointer:fine)').matches) {
        hero.addEventListener('mousemove', function (evento) {
            const rect = hero.getBoundingClientRect();
            const x = (evento.clientX - rect.left) / rect.width - .5;
            const y = (evento.clientY - rect.top) / rect.height - .5;
            dashboard.querySelectorAll('[data-depth]').forEach(function (elemento) {
                const profundidad = Number(elemento.dataset.depth || 1);
                elemento.style.setProperty('--parallax-x', `${x * 15 * profundidad}px`);
                elemento.style.setProperty('--parallax-y', `${y * 12 * profundidad}px`);
            });
        });
        hero.addEventListener('mouseleave', function () {
            dashboard.querySelectorAll('[data-depth]').forEach(function (elemento) {
                elemento.style.removeProperty('--parallax-x');
                elemento.style.removeProperty('--parallax-y');
            });
        });
    }

    /* Modal informativo de servicios. */
    const modal = document.getElementById('serviceModal');
    const modalTitulo = document.getElementById('serviceModalTitle');
    const modalTexto = document.getElementById('serviceModalText');

    function cerrarModal() {
        if (!modal) return;
        modal.classList.remove('active');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('modal-open');
    }

    document.querySelectorAll('.service-more').forEach(function (boton) {
        boton.addEventListener('click', function () {
            const tarjeta = boton.closest('.service-card');
            if (!modal || !tarjeta) return;
            modalTitulo.textContent = tarjeta.dataset.title || tarjeta.querySelector('h3')?.textContent || 'Servicio Vida Plena';
            modalTexto.textContent = tarjeta.dataset.detail || tarjeta.querySelector('p')?.textContent || '';
            modal.classList.add('active');
            modal.setAttribute('aria-hidden', 'false');
            document.body.classList.add('modal-open');
        });
    });

    document.querySelectorAll('[data-close-modal]').forEach(function (elemento) {
        elemento.addEventListener('click', cerrarModal);
    });
    document.addEventListener('keydown', function (evento) {
        if (evento.key === 'Escape') cerrarModal();
    });

    /* Botones de especialidades: llevan al formulario y preseleccionan la opción. */
    document.querySelectorAll('.specialty-book').forEach(function (boton) {
        boton.addEventListener('click', function () {
            const especialidad = boton.dataset.specialty;
            const select = document.getElementById('solicitudEspecialidad');
            document.getElementById('agendar')?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });

            let intentos = 0;
            const seleccionar = window.setInterval(function () {
                intentos += 1;
                if (select) {
                    const opcion = Array.from(select.options).find(item => item.textContent.trim() === especialidad);
                    if (opcion) {
                        select.value = opcion.value;
                        select.dispatchEvent(new Event('change', { bubbles: true }));
                        window.clearInterval(seleccionar);
                    }
                }
                if (intentos >= 20) window.clearInterval(seleccionar);
            }, 100);
        });
    });

    /* Efecto de inclinación sutil para tarjetas visuales. */
    if (!prefersReducedMotion && window.matchMedia('(pointer:fine)').matches) {
        document.querySelectorAll('.specialty-card, .team-card').forEach(function (tarjeta) {
            tarjeta.addEventListener('mousemove', function (evento) {
                const rect = tarjeta.getBoundingClientRect();
                const rx = ((evento.clientY - rect.top) / rect.height - .5) * -4;
                const ry = ((evento.clientX - rect.left) / rect.width - .5) * 4;
                tarjeta.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-5px)`;
            });
            tarjeta.addEventListener('mouseleave', function () {
                tarjeta.style.transform = '';
            });
        });
    }
});
