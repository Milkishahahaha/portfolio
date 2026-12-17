'use strict';

function createMotionStore(initialEnabled = true) {
  const listeners = new Set();
  let state = { animationsEnabled: initialEnabled };

  function reducer(currentState, action) {
    switch (action.type) {
      case 'SET_ANIMATIONS':
        return { ...currentState, animationsEnabled: Boolean(action.payload) };
      case 'TOGGLE_ANIMATIONS':
        return { ...currentState, animationsEnabled: !currentState.animationsEnabled };
      default:
        return currentState;
    }
  }

  return {
    getState: () => state,
    dispatch: (action) => {
      state = reducer(state, action);
      listeners.forEach((listener) => listener(state));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

const motionStore = createMotionStore(true);

function isAnimationsEnabled() {
  return motionStore.getState().animationsEnabled;
}

document.addEventListener('DOMContentLoaded', () => {
  initThemeToggle();
  initMotionToggle();
  initIntroAnimations();
  initCarousel();
  initWorkModal();
  initFeedbackForm();
});

/* 1. Переключение темы и сохранение в localStorage с обработкой ошибок */
function initThemeToggle() {
  const toggleBtn = document.querySelector('#themeToggle');
  if (!toggleBtn) return;

  const storageKey = 'portfolio-theme';

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    toggleBtn.setAttribute('aria-pressed', String(isDark));
    toggleBtn.textContent = isDark ? '☀️ Светлая тема' : '🌙 Тёмная тема';
  }

  try {
    const savedTheme = localStorage.getItem(storageKey);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      applyTheme(savedTheme);
    }
  } catch (error) {
    console.warn('Не удалось прочитать тему из localStorage:', error);
  }

  toggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const nextTheme = current === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);

    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch (error) {
      console.warn('Не удалось сохранить тему в localStorage:', error);
    }
  });
}

/* 1b. Переключение анимаций через Redux-подобный store + localStorage */
function initMotionToggle() {
  const motionBtn = document.querySelector('#motionToggle');
  const motionStorageKey = 'portfolio-animations-enabled';

  function syncMotionState(state) {
    const enabled = state.animationsEnabled;
    document.documentElement.classList.toggle('animations-disabled', !enabled);

    if (typeof window.gsap !== 'undefined' && window.gsap.globalTimeline) {
      if (enabled) {
        window.gsap.globalTimeline.resume();
      } else {
        window.gsap.globalTimeline.pause();
      }
    }

    if (motionBtn) {
      motionBtn.setAttribute('aria-pressed', String(!enabled));
      motionBtn.textContent = enabled ? '✨ Анимации: ВКЛ' : '⏸ Анимации: ВЫКЛ';
    }
  }

  motionStore.subscribe((state) => {
    syncMotionState(state);
    try {
      localStorage.setItem(motionStorageKey, String(state.animationsEnabled));
    } catch (error) {
      console.warn('Не удалось сохранить настройку анимаций в localStorage:', error);
    }
  });

  try {
    const savedMotion = localStorage.getItem(motionStorageKey);
    if (savedMotion === 'false' || savedMotion === 'true') {
      motionStore.dispatch({
        type: 'SET_ANIMATIONS',
        payload: savedMotion === 'true'
      });
    } else {
      syncMotionState(motionStore.getState());
    }
  } catch (error) {
    console.warn('Не удалось прочитать настройку анимаций из localStorage:', error);
    syncMotionState(motionStore.getState());
  }

  if (motionBtn) {
    motionBtn.addEventListener('click', () => {
      motionStore.dispatch({ type: 'TOGGLE_ANIMATIONS' });
    });
  }
}

/* 2. Плавное появление элементов через GSAP */
function initIntroAnimations() {
  if (typeof window.gsap === 'undefined' || !isAnimationsEnabled()) return;

  window.gsap.from('.navbar__nav', {
    y: -16,
    opacity: 0,
    duration: 0.6,
    ease: 'power2.out'
  });

  window.gsap.from('.photo-wrapper, .notepad-card', {
    y: 22,
    opacity: 0,
    duration: 0.7,
    stagger: 0.15,
    ease: 'power2.out'
  });
}

/* 3. Карусель работ (кнопки, точки, свайпы, GSAP-переход) */
function initCarousel() {
  const track = document.querySelector('#carouselTrack');
  const nextBtn = document.querySelector('#nextBtn');
  const prevBtn = document.querySelector('#prevBtn');
  const dotsContainer = document.querySelector('#carouselDots');

  if (!track || !nextBtn || !prevBtn || !dotsContainer) return;

  const slides = Array.from(track.children);
  if (slides.length === 0) return;

  let currentIndex = 0;

  function renderDots() {
    dotsContainer.innerHTML = '';
    slides.forEach((_, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = index === 0 ? 'dot active' : 'dot';
      dot.dataset.index = String(index);
      dot.setAttribute('aria-label', `Перейти к работе ${index + 1}`);
      dotsContainer.appendChild(dot);
    });
  }

  function updateDots(index) {
    const dots = dotsContainer.querySelectorAll('.dot');
    dots.forEach((dot, idx) => {
      dot.classList.toggle('active', idx === index);
    });
  }

  function getVisibleCount() {
    return window.innerWidth >= 481 ? 2 : 1;
  }

  function getStepSize() {
    const firstSlide = slides[0];
    if (!firstSlide) return 0;
    const width = firstSlide.getBoundingClientRect().width;
    const gap = parseFloat(getComputedStyle(track).gap) || 20;
    return width + gap;
  }

  function goToSlide(index, animate = true) {
    const maxIndex = Math.max(0, slides.length - getVisibleCount());
    if (index < 0) {
      currentIndex = maxIndex;
    } else if (index > maxIndex) {
      currentIndex = 0;
    } else {
      currentIndex = index;
    }

    const targetX = -currentIndex * getStepSize();
    const shouldAnimate = animate && isAnimationsEnabled();

    if (typeof window.gsap !== 'undefined') {
      if (shouldAnimate) {
        window.gsap.to(track, {
          x: targetX,
          duration: 0.45,
          ease: 'power2.out'
        });
      } else {
        window.gsap.set(track, { x: targetX });
      }
    } else {
      track.style.transform = `translateX(${targetX}px)`;
    }

    updateDots(currentIndex);
  }

  renderDots();

  dotsContainer.addEventListener('click', (event) => {
    const dot = event.target.closest('.dot');
    if (!dot) return;
    const index = Number(dot.dataset.index);
    if (!Number.isNaN(index)) {
      goToSlide(index);
    }
  });

  nextBtn.addEventListener('click', () => goToSlide(currentIndex + 1));
  prevBtn.addEventListener('click', () => goToSlide(currentIndex - 1));
  window.addEventListener('resize', () => goToSlide(currentIndex, false));

  let startX = 0;
  track.addEventListener('touchstart', (event) => {
    if (event.touches.length > 0) {
      startX = event.touches[0].clientX;
    }
  }, { passive: true });

  track.addEventListener('touchend', (event) => {
    if (event.changedTouches.length === 0) return;
    const diff = startX - event.changedTouches[0].clientX;
    if (diff > 40) {
      goToSlide(currentIndex + 1);
    } else if (diff < -40) {
      goToSlide(currentIndex - 1);
    }
  });
}

/* 4. Модальное окно просмотра работы при клике */
function initWorkModal() {
  const track = document.querySelector('#carouselTrack');
  const modal = document.querySelector('#workModal');
  const modalDialog = modal ? modal.querySelector('.modal__dialog') : null;
  const modalImg = document.querySelector('#modalImg');
  const modalTitle = document.querySelector('#modalTitle');
  const modalDesc = document.querySelector('#modalDesc');
  const closeBtn = document.querySelector('#modalCloseBtn');

  if (!track || !modal || !modalImg || !modalTitle || !modalDesc || !closeBtn) return;

  let lastTrigger = null;

  function openModal(trigger) {
    lastTrigger = trigger;
    modalImg.src = trigger.dataset.modalSrc || '';
    modalImg.alt = trigger.dataset.modalTitle || 'Просмотр работы';
    modalTitle.textContent = trigger.dataset.modalTitle || '';
    modalDesc.textContent = trigger.dataset.modalDesc || '';
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn.focus();

    if (modalDialog && typeof window.gsap !== 'undefined' && isAnimationsEnabled()) {
      window.gsap.fromTo(
        modalDialog,
        { scale: 0.92, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.25, ease: 'power2.out' }
      );
    }
  }

  function closeModal() {
    modal.hidden = true;
    document.body.style.overflow = '';
    if (lastTrigger) {
      lastTrigger.focus();
    }
  }

  track.addEventListener('click', (event) => {
    const trigger = event.target.closest('.work-trigger');
    if (trigger) {
      openModal(trigger);
    }
  });

  modal.addEventListener('click', (event) => {
    if (event.target.hasAttribute('data-modal-close') || event.target === closeBtn) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) {
      closeModal();
    }
  });
}

/* 5. Валидация формы обратной связи */
function initFeedbackForm() {
  const form = document.querySelector('#feedbackForm');
  const nameInput = document.querySelector('#senderName');
  const emailInput = document.querySelector('#senderEmail');
  const messageInput = document.querySelector('#senderMessage');
  const statusEl = document.querySelector('#formStatus');

  if (!form || !nameInput || !emailInput || !messageInput || !statusEl) return;

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function setFieldError(input, errorId, message) {
    const errorEl = document.querySelector(`#${errorId}`);
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (errorEl) {
      errorEl.textContent = message;
    }
    return !message;
  }

  function validateName() {
    const value = nameInput.value.trim();
    return setFieldError(
      nameInput,
      'senderNameError',
      value.length < 2 ? 'Введите имя (минимум 2 символа).' : ''
    );
  }

  function validateEmail() {
    const value = emailInput.value.trim();
    return setFieldError(
      emailInput,
      'senderEmailError',
      !emailPattern.test(value) ? 'Введите корректный email.' : ''
    );
  }

  function validateMessage() {
    const value = messageInput.value.trim();
    return setFieldError(
      messageInput,
      'senderMessageError',
      value.length < 10 ? 'Напишите сообщение длиной от 10 символов.' : ''
    );
  }

  function validateForm() {
    const isNameValid = validateName();
    const isEmailValid = validateEmail();
    const isMsgValid = validateMessage();
    return isNameValid && isEmailValid && isMsgValid;
  }

  nameInput.addEventListener('blur', validateName);
  emailInput.addEventListener('blur', validateEmail);
  messageInput.addEventListener('blur', validateMessage);

  form.addEventListener('input', (event) => {
    statusEl.textContent = '';
    const target = event.target;
    if (target === nameInput) {
      setFieldError(nameInput, 'senderNameError', '');
    } else if (target === emailInput) {
      setFieldError(emailInput, 'senderEmailError', '');
    } else if (target === messageInput) {
      setFieldError(messageInput, 'senderMessageError', '');
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!validateForm()) return;

    statusEl.textContent = `Спасибо, ${nameInput.value.trim()}! Сообщение проверено и готово к отправке.`;
    form.reset();
  });
}
