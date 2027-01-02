const root = document.documentElement;

/* ===========================
   深浅色主题切换（两态：跟随系统 + 反相覆写，跨标签页同步）
   =========================== */
const themeToggle = document.getElementById('themeToggle');
const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');

function getStoredTheme() {
    try {
        const value = localStorage.getItem('theme');
        return value === 'light' || value === 'dark' ? value : null;
    } catch {
        return null;
    }
}

function getSystemTheme() {
    return darkSchemeQuery.matches ? 'dark' : 'light';
}

function getResolvedTheme(stored = getStoredTheme()) {
    return stored ?? getSystemTheme();
}

function applyThemePreference(stored) {
    if (stored === 'light' || stored === 'dark') {
        if (colorSchemeMeta) colorSchemeMeta.content = stored;
        root.dataset.theme = stored;
    } else {
        if (colorSchemeMeta) colorSchemeMeta.content = 'light dark';
        delete root.dataset.theme;
    }
}

if (themeToggle) {
    const themeLabel = themeToggle.querySelector('.theme-label');

    function syncThemeButton(stored = getStoredTheme()) {
        const resolved = getResolvedTheme(stored);
        const nextLabel = resolved === 'light' ? '深色模式' : '浅色模式';
        if (themeLabel) themeLabel.textContent = nextLabel;
        themeToggle.setAttribute('aria-label', `切换到${nextLabel}`);
    }

    applyThemePreference(getStoredTheme());
    syncThemeButton();
    themeToggle.hidden = false;

    themeToggle.addEventListener('click', () => {
        const target = getResolvedTheme() === 'light' ? 'dark' : 'light';
        const nextStored = target === getSystemTheme() ? null : target;
        applyThemePreference(nextStored);
        syncThemeButton(nextStored);
        try {
            if (nextStored) {
                localStorage.setItem('theme', nextStored);
            } else {
                localStorage.removeItem('theme');
            }
        } catch {
            // 存储不可用时仍可切换当前页面的主题。
        }
    });

    // 仅同步按钮文案，不擅自清除用户已显式保存的主题覆写
    darkSchemeQuery.addEventListener('change', () => {
        syncThemeButton();
    });

    // 跨标签页主题变更同步
    window.addEventListener('storage', event => {
        if (event.key !== 'theme' && event.key !== null) return;
        const stored = getStoredTheme();
        applyThemePreference(stored);
        syncThemeButton(stored);
    });
}

/* ===========================
   Hero 引言随机展示与切换
   =========================== */
const quotes = Array.from(document.querySelectorAll('.hero-quote p'));
const quoteSwitch = document.getElementById('quoteSwitch');
if (quotes.length > 0) {
    let quoteIndex = Math.floor(Math.random() * quotes.length);
    const renderQuote = () => {
        quotes.forEach((quote, index) => quote.classList.toggle('is-current', index === quoteIndex));
    };
    renderQuote();

    if (quoteSwitch && quotes.length > 1) {
        quoteSwitch.hidden = false;
        quoteSwitch.addEventListener('click', () => {
            quoteIndex = (quoteIndex + 1) % quotes.length;
            renderQuote();
        });
    }
}

/* ===========================
   一键复制邮箱
   =========================== */
const copyEmailBtn = document.getElementById('copyEmailBtn');
if (copyEmailBtn && navigator.clipboard?.writeText) {
    copyEmailBtn.hidden = false;
    let resetTimer;
    copyEmailBtn.addEventListener('click', async () => {
        const email = copyEmailBtn.dataset.email;
        try {
            await navigator.clipboard.writeText(email);
            copyEmailBtn.textContent = '已复制';
            clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
                copyEmailBtn.textContent = '复制邮箱';
            }, 2000);
        } catch {
            copyEmailBtn.textContent = '复制失败';
        }
    });
}

/* ===========================
   统一站内 Markdown 阅读器（<dialog>）
   =========================== */
const articleDialog = document.getElementById('article-modal');
let openReader = null;

if (articleDialog && typeof articleDialog.showModal === 'function') {
    const titleEl = document.getElementById('article-title');
    const badgeEl = document.getElementById('article-badge');
    const contentEl = articleDialog.querySelector('.modal-body');
    const statusEl = articleDialog.querySelector('[role="status"]');
    const retryBtn = articleDialog.querySelector('.modal-retry');
    const closeBtn = articleDialog.querySelector('.modal-close');
    const pagerEl = document.getElementById('modalPager');
    const prevBtn = document.getElementById('modalPrevBtn');
    const nextBtn = document.getElementById('modalNextBtn');

    let activeUrl = '';
    let requestController = null;
    let activeSequence = null;
    let domPurifyPromise = null;
    let supportsDisplayTransition;

    function canTransitionDisplay() {
        if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
        if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
            return false;
        }
        const probe = document.createElement('div');
        probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
        document.body.appendChild(probe);
        getComputedStyle(probe).display;
        probe.style.display = 'none';
        supportsDisplayTransition = getComputedStyle(probe).display === 'block';
        probe.remove();
        return supportsDisplayTransition;
    }

    function supportsTopLayerExit() {
        return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
    }

    async function closeTopLayer(dialog) {
        if (!dialog.open || dialog.hasAttribute('data-closing')) return;
        if (!supportsTopLayerExit()) {
            dialog.setAttribute('data-closing', '');
            const animations = dialog.getAnimations({ subtree: true });
            if (animations.length > 0) {
                await Promise.race([
                    Promise.allSettled(animations.map(a => a.finished)),
                    new Promise(resolve => setTimeout(resolve, 600))
                ]);
            }
            if (!dialog.hasAttribute('data-closing')) return;
            dialog.removeAttribute('data-closing');
        }
        dialog.close();
    }

    function loadDOMPurify() {
        domPurifyPromise ??= import('./vendor/dompurify-3.4.17.js').then(mod => mod.default ?? mod);
        return domPurifyPromise;
    }

    async function parseSanitizedMarkdownNodes(rawHtml) {
        if ('parseHTML' in Document && typeof Document.parseHTML === 'function') {
            const doc = Document.parseHTML(rawHtml);
            const fragment = document.createDocumentFragment();
            if (doc.body) {
                fragment.append(...doc.body.childNodes);
            }
            return fragment;
        }
        const DOMPurify = await loadDOMPurify();
        return DOMPurify.sanitize(rawHtml, {
            USE_PROFILES: { html: true },
            FORBID_TAGS: ['style'],
            FORBID_ATTR: ['style'],
            RETURN_DOM_FRAGMENT: true
        });
    }

    function enhanceRenderedMarkdown(fragment) {
        // 包裹 Markdown 表格并补齐表头 scope，确保无障碍语义与窄屏横滑
        fragment.querySelectorAll('table').forEach(table => {
            table.querySelectorAll('thead th').forEach(th => {
                if (!th.hasAttribute('scope')) th.setAttribute('scope', 'col');
            });
            const wrap = document.createElement('div');
            wrap.className = 'table-wrap';
            table.parentNode.insertBefore(wrap, table);
            wrap.append(table);
        });

        // 可滚动代码块支持键盘聚焦与区域说明
        fragment.querySelectorAll('pre').forEach(pre => {
            pre.setAttribute('tabindex', '0');
            pre.setAttribute('role', 'region');
            pre.setAttribute('aria-label', '代码块');
        });

        // 延迟加载文章正文图片，避免阻塞首屏渲染
        fragment.querySelectorAll('img').forEach(img => {
            if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
        });

        // 外部链接安全属性
        fragment.querySelectorAll('a[href]').forEach(anchor => {
            try {
                const targetUrl = new URL(anchor.getAttribute('href'), window.location.origin);
                if (targetUrl.origin !== window.location.origin && /^https?:$/i.test(targetUrl.protocol)) {
                    anchor.target = '_blank';
                    anchor.rel = 'noopener noreferrer';
                }
            } catch {
                // 忽略非标准链接
            }
        });
    }

    async function loadMarkdown(url) {
        requestController?.abort();
        requestController = new AbortController();
        const { signal } = requestController;
        contentEl.replaceChildren();
        statusEl.textContent = '正在加载内容…';
        retryBtn.hidden = true;

        try {
            const [response, { marked }] = await Promise.all([
                fetch(url, { signal }),
                import('./vendor/marked-18.1.3.js')
            ]);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const markdown = await response.text();
            if (signal.aborted) return;

            const fragment = await parseSanitizedMarkdownNodes(marked.parse(markdown));
            if (signal.aborted) return;

            enhanceRenderedMarkdown(fragment);
            contentEl.replaceChildren(fragment);
            statusEl.textContent = '';
        } catch {
            if (signal.aborted) return;
            statusEl.textContent = '内容加载失败，请重试。';
            retryBtn.hidden = false;
        }
    }

    function syncPager() {
        if (!activeSequence || activeSequence.items.length <= 1) {
            pagerEl.hidden = true;
            return;
        }
        const { items, index } = activeSequence;
        const prevItem = items[index - 1];
        const nextItem = items[index + 1];

        pagerEl.hidden = false;
        prevBtn.disabled = !prevItem;
        prevBtn.textContent = prevItem ? `← ${prevItem.shortLabel}` : '← 已是首篇';
        nextBtn.disabled = !nextItem;
        nextBtn.textContent = nextItem ? `${nextItem.shortLabel} →` : '已是末篇 →';
    }

    openReader = ({ url, title, badge = '', mode = 'essay', protectedCopy = false, sequence = null }) => {
        activeUrl = url;
        activeSequence = sequence;
        titleEl.textContent = title;
        if (badge) {
            badgeEl.textContent = badge;
            badgeEl.hidden = false;
        } else {
            badgeEl.textContent = '';
            badgeEl.hidden = true;
        }
        contentEl.dataset.readingMode = mode;
        contentEl.dataset.protected = String(protectedCopy);
        syncPager();

        if (!articleDialog.open) {
            articleDialog.showModal();
        }
        articleDialog.scrollTop = 0;
        loadMarkdown(url);
    };

    prevBtn?.addEventListener('click', () => {
        if (!activeSequence || activeSequence.index <= 0) return;
        const nextIndex = activeSequence.index - 1;
        const target = activeSequence.items[nextIndex];
        openReader({
            url: target.url,
            title: target.title,
            badge: target.badge,
            mode: 'note',
            protectedCopy: false,
            sequence: { items: activeSequence.items, index: nextIndex }
        });
    });

    nextBtn?.addEventListener('click', () => {
        if (!activeSequence || activeSequence.index >= activeSequence.items.length - 1) return;
        const nextIndex = activeSequence.index + 1;
        const target = activeSequence.items[nextIndex];
        openReader({
            url: target.url,
            title: target.title,
            badge: target.badge,
            mode: 'note',
            protectedCopy: false,
            sequence: { items: activeSequence.items, index: nextIndex }
        });
    });

    document.querySelectorAll('[data-article]').forEach(link => {
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openReader({
                url: link.href,
                title: link.querySelector('.btn-text')?.textContent || link.textContent.trim(),
                badge: link.dataset.category || '文章',
                mode: 'essay',
                protectedCopy: true
            });
        });
    });

    retryBtn.addEventListener('click', () => {
        closeBtn.focus();
        if (activeUrl) loadMarkdown(activeUrl);
    });

    // 统一路由关闭表单、Esc 与外部点击，使不支持 overlay/discrete display 过渡的浏览器也能平滑退场
    const closeForm = articleDialog.querySelector('form[method="dialog"]');
    closeForm?.addEventListener('submit', event => {
        if (supportsTopLayerExit()) return;
        event.preventDefault();
        closeTopLayer(articleDialog);
    });

    articleDialog.addEventListener('cancel', event => {
        if (supportsTopLayerExit()) return;
        event.preventDefault();
        closeTopLayer(articleDialog);
    });

    // Safari 等不支持 dialog[closedby="any"] 时的精准外部点击关闭兜底
    if (!('closedBy' in HTMLDialogElement.prototype)) {
        const isOutside = (event, dialog) => {
            const rect = dialog.getBoundingClientRect();
            return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
        };
        let pressedOutside = false;
        articleDialog.addEventListener('pointerdown', event => {
            pressedOutside = isOutside(event, articleDialog);
        });
        articleDialog.addEventListener('pointerup', event => {
            if (pressedOutside && isOutside(event, articleDialog)) {
                closeTopLayer(articleDialog);
            }
        });
    }

    articleDialog.addEventListener('close', () => {
        if (articleDialog.open) return;
        articleDialog.removeAttribute('data-closing');
        requestController?.abort();
        activeSequence = null;
        pagerEl.hidden = true;
        contentEl.replaceChildren();
        articleDialog.returnValue = '';
    });

    for (const eventName of ['contextmenu', 'copy', 'cut']) {
        contentEl.addEventListener(eventName, event => {
            if (contentEl.dataset.protected === 'true') {
                event.preventDefault();
            }
        });
    }
}

/* ===========================
   学习天地（按课程分类 + 五大板块）
   =========================== */
const studyListView = document.getElementById('studyListView');
const studyDetailView = document.getElementById('studyDetailView');
const studyGrid = document.getElementById('studyGrid');
const studyFilters = document.getElementById('studyFilters');
const studySearch = document.getElementById('studySearch');
const studySearchClear = document.getElementById('studySearchClear');
const studyMetrics = document.getElementById('studyMetrics');
const studyNotice = document.getElementById('studyNotice');
const studyEmpty = document.getElementById('studyEmpty');
const studyEmptyText = document.getElementById('studyEmptyText');
const studyReset = document.getElementById('studyReset');

if (studyListView && studyDetailView && studyGrid && studyFilters && studySearch) {
    const state = {
        courses: [],
        category: '全部',
        query: '',
        activeCourseId: null,
        activeTab: 'all',
        lectureOrder: 'asc'
    };

    const isMarkdownLink = (url, format) => /\.md(?:$|[?#])/i.test(url || '') || /^md$/i.test(format || '');
    const isPdfLink = (url, format) => /\.pdf(?:$|[?#])/i.test(url || '') || /^pdf$/i.test(format || '');

    const getDownloadFilename = (url, fallbackTitle) => {
        try {
            const pathname = new URL(url, window.location.origin).pathname;
            const raw = decodeURIComponent(pathname.split('/').pop() || '');
            if (raw) return raw;
        } catch {
            // 回退到标题名称
        }
        return `${fallbackTitle || 'material'}.pdf`;
    };

    function getCourseCounts(course) {
        const compilations = course.pastExams?.compilations?.length || 0;
        const yearFiles = (course.pastExams?.years || []).reduce((sum, y) => sum + (y.files?.length || 0), 0);
        const pastExams = compilations + yearFiles;
        const openBook = course.openBook?.length || 0;
        const reviewMaterials = course.reviewMaterials?.length || 0;
        const assignments = course.assignments?.length || 0;
        const lectureNotes = course.lectureNotes?.length || 0;
        const hasReview = Boolean(course.review?.file);
        return {
            hasReview,
            pastExams,
            openBook,
            reviewMaterials,
            assignments,
            lectureNotes,
            totalFiles: pastExams + openBook + reviewMaterials + assignments
        };
    }

    function updateMetrics(filteredCount) {
        const totalCourses = state.courses.length;
        let totalFiles = 0;
        let totalLectures = 0;
        for (const course of state.courses) {
            const counts = getCourseCounts(course);
            totalFiles += counts.totalFiles;
            totalLectures += counts.lectureNotes;
        }

        studyMetrics.replaceChildren();
        const cNum = document.createElement('strong');
        cNum.textContent = String(totalCourses);
        const fNum = document.createElement('strong');
        fNum.textContent = String(totalFiles);
        const lNum = document.createElement('strong');
        lNum.textContent = String(totalLectures);

        studyMetrics.append(cNum, ' 门课程  /  ', fNum, ' 份资料  /  ', lNum, ' 篇概要');
        if (!state.activeCourseId && filteredCount !== totalCourses) {
            const mNum = document.createElement('strong');
            mNum.textContent = String(filteredCount);
            studyMetrics.append('  /  匹配 ', mNum);
        }
    }

    function renderFilters() {
        const counts = new Map();
        for (const course of state.courses) {
            const cat = course.category || '其他课程';
            counts.set(cat, (counts.get(cat) || 0) + 1);
        }

        const categories = [['全部', state.courses.length], ...counts.entries()];
        studyFilters.replaceChildren();

        for (const [cat, count] of categories) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'filter-tab';
            button.setAttribute('aria-pressed', String(state.category === cat));

            const label = document.createElement('span');
            label.textContent = cat;
            const countSpan = document.createElement('span');
            countSpan.className = 'filter-count';
            countSpan.textContent = String(count);

            button.append(label, countSpan);
            button.addEventListener('click', () => {
                state.category = cat;
                renderFilters();
                renderCourseList();
            });
            studyFilters.append(button);
        }
    }

    function createFileListItem(courseName, sectionLabel, item) {
        const li = document.createElement('li');
        const mdDoc = isMarkdownLink(item.url, item.format);
        const pdfDoc = !mdDoc && isPdfLink(item.url, item.format);

        if (mdDoc) {
            // Markdown 文件：原生 button，仅限页面内阅读器访问
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'file-item';

            const fmt = document.createElement('span');
            fmt.className = 'file-format';
            fmt.textContent = 'MD';

            const info = document.createElement('span');
            info.className = 'file-info';
            const title = document.createElement('span');
            title.className = 'file-title';
            title.textContent = item.title;
            info.append(title);
            if (item.note) {
                const note = document.createElement('span');
                note.className = 'file-note';
                note.textContent = item.note;
                info.append(note);
            }

            const action = document.createElement('span');
            action.className = 'file-action-text';
            const arrow = document.createElement('span');
            arrow.className = 'btn-arrow';
            arrow.setAttribute('aria-hidden', 'true');
            arrow.textContent = ' →';
            action.append('阅读', arrow);

            btn.append(fmt, info, action);
            btn.addEventListener('click', () => {
                if (!openReader) return;
                openReader({
                    url: item.url,
                    title: `${courseName} · ${item.title}`,
                    badge: sectionLabel,
                    mode: 'note',
                    protectedCopy: false
                });
            });
            li.append(btn);
            return li;
        }

        if (pdfDoc) {
            // PDF 文件：支持新标签页预览与直接下载
            li.className = 'file-row--pdf';

            const openLink = document.createElement('a');
            openLink.className = 'file-item';
            openLink.href = item.url || '#';
            openLink.target = '_blank';
            openLink.rel = 'noopener noreferrer';
            openLink.title = `在新标签页中打开 ${item.title}`;

            const fmt = document.createElement('span');
            fmt.className = 'file-format file-format--pdf';
            fmt.textContent = 'PDF';

            const info = document.createElement('span');
            info.className = 'file-info';
            const title = document.createElement('span');
            title.className = 'file-title';
            title.textContent = item.title;
            info.append(title);
            if (item.note) {
                const note = document.createElement('span');
                note.className = 'file-note';
                note.textContent = item.note;
                info.append(note);
            }

            const action = document.createElement('span');
            action.className = 'file-action-text';
            const arrow = document.createElement('span');
            arrow.className = 'btn-arrow';
            arrow.setAttribute('aria-hidden', 'true');
            arrow.textContent = ' ↗';
            action.append('预览', arrow);

            openLink.append(fmt, info, action);

            const dlLink = document.createElement('a');
            dlLink.className = 'file-download-btn';
            dlLink.href = item.url || '#';
            dlLink.download = item.filename || getDownloadFilename(item.url, item.title);
            dlLink.textContent = '下载';
            dlLink.setAttribute('aria-label', `下载 ${item.title}`);

            li.append(openLink, dlLink);
            return li;
        }

        const link = document.createElement('a');
        link.className = 'file-item';
        link.href = item.url || '#';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';

        const fmt = document.createElement('span');
        fmt.className = 'file-format';
        fmt.textContent = item.format || 'FILE';

        const info = document.createElement('span');
        info.className = 'file-info';
        const title = document.createElement('span');
        title.className = 'file-title';
        title.textContent = item.title;
        info.append(title);
        if (item.note) {
            const note = document.createElement('span');
            note.className = 'file-note';
            note.textContent = item.note;
            info.append(note);
        }

        const arrow = document.createElement('span');
        arrow.className = 'btn-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '↗';

        link.append(fmt, info, arrow);
        li.append(link);
        return li;
    }

    let lastOpenedCourseId = null;

    function openCourseDetail(courseId, initialTab = 'all') {
        lastOpenedCourseId = courseId;
        state.activeCourseId = courseId;
        state.activeTab = initialTab;
        studyListView.hidden = true;
        studyDetailView.hidden = false;
        renderCourseDetail();
        updateMetrics(state.courses.length);
        studyDetailView.querySelector('.detail-head h3')?.focus();
    }

    function closeCourseDetail() {
        const returnCourseId = lastOpenedCourseId;
        state.activeCourseId = null;
        studyDetailView.hidden = true;
        studyListView.hidden = false;
        renderCourseList();
        if (returnCourseId) {
            const trigger = studyGrid.querySelector(`.course-open-btn[data-course-id="${CSS.escape(returnCourseId)}"]`);
            trigger?.focus();
        }
    }

    function renderCourseDetail() {
        const course = state.courses.find(c => c.id === state.activeCourseId);
        if (!course) {
            closeCourseDetail();
            return;
        }

        const counts = getCourseCounts(course);
        studyDetailView.replaceChildren();

        // 顶部返回与课程快切栏
        const topbar = document.createElement('div');
        topbar.className = 'detail-topbar';

        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'detail-back-btn';
        backBtn.textContent = '← 返回课程列表';
        backBtn.addEventListener('click', closeCourseDetail);

        const switcher = document.createElement('nav');
        switcher.className = 'detail-course-switch';
        switcher.setAttribute('aria-label', '切换课程');
        for (const c of state.courses) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'detail-switch-btn';
            btn.textContent = c.name;
            if (c.id === course.id) {
                btn.setAttribute('aria-current', 'true');
            }
            btn.addEventListener('click', () => {
                if (c.id !== course.id) openCourseDetail(c.id, 'all');
            });
            switcher.append(btn);
        }

        topbar.append(backBtn, switcher);

        // 课程标题与元信息
        const head = document.createElement('div');
        head.className = 'detail-head';
        const h3 = document.createElement('h3');
        h3.tabIndex = -1;
        h3.textContent = course.name;
        const meta = document.createElement('p');
        meta.className = 'detail-meta';
        meta.textContent = [course.category, course.semester, course.credits, course.teacher ? `教师：${course.teacher}` : '']
            .filter(Boolean)
            .join(' · ');
        head.append(h3, meta);
        if (course.summary) {
            const summary = document.createElement('p');
            summary.className = 'detail-summary';
            summary.textContent = course.summary;
            head.append(summary);
        }

        // 分区筛选标签（仅显示常用分区或本课有内容的分区）
        const tabDefs = [
            { id: 'all', label: '全部板块', count: null },
            { id: 'review', label: '课程体验', count: counts.hasReview ? 1 : 0 },
            { id: 'pastExams', label: '期末历年题', count: counts.pastExams },
            { id: 'openBook', label: '开卷资料', count: counts.openBook },
            { id: 'reviewMaterials', label: '复习资料', count: counts.reviewMaterials },
            ...(counts.assignments > 0 ? [{ id: 'assignments', label: '思考题与论文', count: counts.assignments }] : []),
            { id: 'lectureNotes', label: '课程概要', count: counts.lectureNotes }
        ];

        const tabs = document.createElement('div');
        tabs.className = 'detail-tabs';
        tabs.setAttribute('role', 'group');
        tabs.setAttribute('aria-label', '按课程资料类别筛选');

        for (const tab of tabDefs) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'filter-tab';
            btn.setAttribute('aria-pressed', String(state.activeTab === tab.id));

            const label = document.createElement('span');
            label.textContent = tab.label;
            btn.append(label);

            if (tab.count !== null) {
                const cnt = document.createElement('span');
                cnt.className = 'filter-count';
                cnt.textContent = String(tab.count);
                btn.append(cnt);
            }

            btn.addEventListener('click', () => {
                state.activeTab = tab.id;
                renderCourseDetail();
            });
            tabs.append(btn);
        }

        const sections = document.createElement('div');
        sections.className = 'detail-sections';
        const show = key => state.activeTab === 'all' || state.activeTab === key;

        // 1. 课程体验（仅站内 MD）
        if (show('review')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '课程体验';
            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = course.review?.updatedAt ? `更新于 ${course.review.updatedAt}` : '';
            bHead.append(bTitle, bCount);
            block.append(bHead);

            if (course.review?.file) {
                const ul = document.createElement('ul');
                ul.className = 'file-list';
                ul.setAttribute('role', 'list');
                ul.append(createFileListItem(course.name, '课程体验', {
                    title: course.review.title || `${course.name} 课程体验`,
                    format: 'MD',
                    url: course.review.file,
                    note: course.review.note || ''
                }));
                block.append(ul);
            } else {
                const empty = document.createElement('p');
                empty.className = 'empty-block-note';
                empty.textContent = '课程体验待补充。';
                block.append(empty);
            }
            sections.append(block);
        }

        // 2. 期末历年题（总编 + 分年份多文件）
        if (show('pastExams')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '期末历年题';
            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = `${counts.pastExams} 份`;
            bHead.append(bTitle, bCount);
            block.append(bHead);

            const compilations = course.pastExams?.compilations || [];
            const years = course.pastExams?.years || [];

            if (compilations.length === 0 && years.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'empty-block-note';
                empty.textContent = '暂无期末历年题。';
                block.append(empty);
            } else {
                if (compilations.length > 0) {
                    const sub = document.createElement('p');
                    sub.className = 'detail-subhead';
                    sub.textContent = '总编';
                    const ul = document.createElement('ul');
                    ul.className = 'file-list';
                    ul.setAttribute('role', 'list');
                    for (const item of compilations) {
                        ul.append(createFileListItem(course.name, '期末历年题 · 总编', item));
                    }
                    block.append(sub, ul);
                }

                if (years.length > 0) {
                    const sub = document.createElement('p');
                    sub.className = 'detail-subhead';
                    sub.textContent = '按年份归档';
                    block.append(sub);

                    for (const group of years) {
                        const yearWrap = document.createElement('div');
                        yearWrap.className = 'year-group';
                        const yLabel = document.createElement('p');
                        yLabel.className = 'year-label';
                        yLabel.textContent = group.label ? `${group.year} · ${group.label}` : group.year;
                        const ul = document.createElement('ul');
                        ul.className = 'file-list';
                        ul.setAttribute('role', 'list');
                        for (const file of (group.files || [])) {
                            ul.append(createFileListItem(course.name, `期末历年题 · ${group.year}`, file));
                        }
                        yearWrap.append(yLabel, ul);
                        block.append(yearWrap);
                    }
                }
            }
            sections.append(block);
        }

        // 3. 开卷资料
        if (show('openBook')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '开卷资料';
            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = `${counts.openBook} 份`;
            bHead.append(bTitle, bCount);
            block.append(bHead);

            const items = course.openBook || [];
            if (items.length > 0) {
                const ul = document.createElement('ul');
                ul.className = 'file-list';
                ul.setAttribute('role', 'list');
                for (const item of items) {
                    ul.append(createFileListItem(course.name, '开卷资料', item));
                }
                block.append(ul);
            } else {
                const empty = document.createElement('p');
                empty.className = 'empty-block-note';
                empty.textContent = '暂无开卷资料。';
                block.append(empty);
            }
            sections.append(block);
        }

        // 4. 复习资料
        if (show('reviewMaterials')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '复习资料';
            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = `${counts.reviewMaterials} 份`;
            bHead.append(bTitle, bCount);
            block.append(bHead);

            const items = course.reviewMaterials || [];
            if (items.length > 0) {
                const ul = document.createElement('ul');
                ul.className = 'file-list';
                ul.setAttribute('role', 'list');
                for (const item of items) {
                    ul.append(createFileListItem(course.name, '复习资料', item));
                }
                block.append(ul);
            } else {
                const empty = document.createElement('p');
                empty.className = 'empty-block-note';
                empty.textContent = '暂无复习资料。';
                block.append(empty);
            }
            sections.append(block);
        }

        // 4.5 思考题与论文（仅当本课有该类资料时展示）
        if (counts.assignments > 0 && show('assignments')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '思考题与论文';
            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = `${counts.assignments} 份`;
            bHead.append(bTitle, bCount);
            block.append(bHead);

            const ul = document.createElement('ul');
            ul.className = 'file-list';
            ul.setAttribute('role', 'list');
            for (const item of (course.assignments || [])) {
                ul.append(createFileListItem(course.name, '思考题与论文', item));
            }
            block.append(ul);
            sections.append(block);
        }

        // 5. 课程概要（多个日期，每个日期一个 MD，仅站内阅读，支持上下讲切换）
        if (show('lectureNotes')) {
            const block = document.createElement('section');
            block.className = 'detail-block';
            const bHead = document.createElement('div');
            bHead.className = 'detail-block-head';
            const bTitle = document.createElement('h4');
            bTitle.className = 'detail-block-title';
            bTitle.textContent = '课程概要';

            const rightControls = document.createElement('div');
            rightControls.className = 'detail-block-tools';

            const bCount = document.createElement('span');
            bCount.className = 'detail-block-count';
            bCount.textContent = `${counts.lectureNotes} 篇`;
            rightControls.append(bCount);

            const notes = Array.isArray(course.lectureNotes) ? [...course.lectureNotes] : [];
            if (notes.length > 1) {
                const sortBtn = document.createElement('button');
                sortBtn.type = 'button';
                sortBtn.className = 'lecture-sort-btn';
                sortBtn.textContent = state.lectureOrder === 'asc' ? '日期正序' : '日期倒序';
                sortBtn.addEventListener('click', () => {
                    state.lectureOrder = state.lectureOrder === 'asc' ? 'desc' : 'asc';
                    renderCourseDetail();
                });
                rightControls.append(sortBtn);
            }

            bHead.append(bTitle, rightControls);
            block.append(bHead);

            if (notes.length > 0) {
                notes.sort((a, b) => {
                    const cmp = String(a.date || '').localeCompare(String(b.date || ''));
                    return state.lectureOrder === 'asc' ? cmp : -cmp;
                });

                const sequenceItems = notes.map(note => ({
                    url: note.file,
                    title: `${course.name} · ${note.title}`,
                    badge: `课程概要 · ${note.date}`,
                    shortLabel: note.date
                }));

                const ul = document.createElement('ul');
                ul.className = 'file-list';
                ul.setAttribute('role', 'list');

                notes.forEach((note, index) => {
                    const li = document.createElement('li');
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'lecture-item';

                    const dateSpan = document.createElement('span');
                    dateSpan.className = 'lecture-date';
                    dateSpan.textContent = note.date;

                    const info = document.createElement('span');
                    info.className = 'file-info';
                    const title = document.createElement('span');
                    title.className = 'file-title';
                    title.textContent = note.title;
                    info.append(title);
                    if (note.summary) {
                        const summary = document.createElement('span');
                        summary.className = 'file-note';
                        summary.textContent = note.summary;
                        info.append(summary);
                    }

                    const action = document.createElement('span');
                    action.className = 'file-action-text';
                    const arrow = document.createElement('span');
                    arrow.className = 'btn-arrow';
                    arrow.setAttribute('aria-hidden', 'true');
                    arrow.textContent = ' →';
                    action.append('阅读', arrow);

                    btn.append(dateSpan, info, action);
                    btn.addEventListener('click', () => {
                        if (!openReader) return;
                        openReader({
                            url: note.file,
                            title: `${course.name} · ${note.title}`,
                            badge: `课程概要 · ${note.date}`,
                            mode: 'note',
                            protectedCopy: false,
                            sequence: { items: sequenceItems, index }
                        });
                    });

                    li.append(btn);
                    ul.append(li);
                });
                block.append(ul);
            } else {
                const empty = document.createElement('p');
                empty.className = 'empty-block-note';
                empty.textContent = '暂无按日期归档的课程概要。';
                block.append(empty);
            }
            sections.append(block);
        }

        studyDetailView.append(topbar, head, tabs, sections);
    }

    function createCourseCard(course) {
        const counts = getCourseCounts(course);
        const article = document.createElement('article');
        article.className = 'course-card';

        const metaLine = document.createElement('div');
        metaLine.className = 'course-meta-line';
        const catSpan = document.createElement('span');
        catSpan.className = 'course-category-text';
        catSpan.textContent = course.category || '课程';
        const rightMeta = document.createElement('span');
        rightMeta.textContent = [course.semester, course.credits, course.code].filter(Boolean).join(' · ');
        metaLine.append(catSpan, rightMeta);

        const titleWrap = document.createElement('div');
        const heading = document.createElement('h3');
        heading.className = 'course-title';
        heading.textContent = course.name;
        titleWrap.append(heading);
        if (course.teacher) {
            const teacher = document.createElement('p');
            teacher.className = 'course-teacher';
            teacher.textContent = `任课教师：${course.teacher}`;
            titleWrap.append(teacher);
        }

        article.append(metaLine, titleWrap);

        if (course.summary) {
            const summary = document.createElement('p');
            summary.className = 'course-summary';
            summary.textContent = course.summary;
            article.append(summary);
        }

        // 极简文字清单，展示该课程包含的模块数量
        const invParts = [];
        if (counts.hasReview) invParts.push('课程体验');
        if (counts.pastExams > 0) invParts.push(`历年题 ${counts.pastExams}`);
        if (counts.openBook > 0) invParts.push(`开卷 ${counts.openBook}`);
        if (counts.reviewMaterials > 0) invParts.push(`复习 ${counts.reviewMaterials}`);
        if (counts.assignments > 0) invParts.push(`作业/论文 ${counts.assignments}`);
        if (counts.lectureNotes > 0) invParts.push(`概要 ${counts.lectureNotes}`);

        const inventory = document.createElement('p');
        inventory.className = 'course-inventory';
        inventory.textContent = invParts.length > 0 ? invParts.join(' · ') : '资料整理中';
        article.append(inventory);

        const actions = document.createElement('div');
        actions.className = 'course-card-actions';

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'course-open-btn';
        openBtn.dataset.courseId = course.id;
        const openText = document.createElement('span');
        openText.textContent = '进入课程资料';
        const openSr = document.createElement('span');
        openSr.className = 'visually-hidden';
        openSr.textContent = `：${course.name}`;
        const openArrow = document.createElement('span');
        openArrow.className = 'btn-arrow';
        openArrow.setAttribute('aria-hidden', 'true');
        openArrow.textContent = '→';
        openBtn.append(openText, openSr, openArrow);
        openBtn.addEventListener('click', () => openCourseDetail(course.id, 'all'));
        actions.append(openBtn);

        if (course.review?.file) {
            const quickReviewBtn = document.createElement('button');
            quickReviewBtn.type = 'button';
            quickReviewBtn.className = 'course-quick-review-btn';
            quickReviewBtn.append('课程体验');
            const quickSr = document.createElement('span');
            quickSr.className = 'visually-hidden';
            quickSr.textContent = `：${course.name}`;
            quickReviewBtn.append(quickSr);
            quickReviewBtn.addEventListener('click', () => {
                if (!openReader) return;
                openReader({
                    url: course.review.file,
                    title: course.review.title || `${course.name} · 课程体验`,
                    badge: course.category || '课程体验',
                    mode: 'note',
                    protectedCopy: false
                });
            });
            actions.append(quickReviewBtn);
        }

        article.append(actions);
        return article;
    }

    function matchesQuery(course, keyword) {
        if (!keyword) return true;
        const pastExamFiles = [
            ...(course.pastExams?.compilations || []),
            ...(course.pastExams?.years || []).flatMap(y => [
                { title: y.year, note: y.label },
                ...(y.files || [])
            ])
        ];
        const haystack = [
            course.name,
            course.code,
            course.category,
            course.semester,
            course.teacher,
            course.summary,
            course.review?.title,
            ...(course.tags || []),
            ...pastExamFiles.flatMap(f => [f.title, f.note, f.format]),
            ...(course.openBook || []).flatMap(f => [f.title, f.note, f.format]),
            ...(course.reviewMaterials || []).flatMap(f => [f.title, f.note, f.format]),
            ...(course.assignments || []).flatMap(f => [f.title, f.note, f.format]),
            ...(course.lectureNotes || []).flatMap(n => [n.date, n.title, n.summary])
        ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
        return haystack.includes(keyword);
    }

    function renderCourseList() {
        const keyword = state.query.trim().toLowerCase();
        const filtered = state.courses.filter(course => {
            const catOk = state.category === '全部' || (course.category || '其他课程') === state.category;
            return catOk && matchesQuery(course, keyword);
        });

        updateMetrics(filtered.length);
        studyGrid.replaceChildren();

        if (filtered.length === 0) {
            studyEmpty.hidden = false;
            studyEmptyText.textContent = state.courses.length === 0
                ? '目前还没有添加课程，可以在 assets/study/courses.json 中新增课程记录。'
                : `没有找到与「${state.query.trim() || state.category}」匹配的课程或资料。`;
            studyReset.hidden = state.courses.length === 0;
            return;
        }

        studyEmpty.hidden = true;
        const fragment = document.createDocumentFragment();
        for (const course of filtered) {
            fragment.append(createCourseCard(course));
        }
        studyGrid.append(fragment);
    }

    let searchTimer = null;
    studySearch.addEventListener('input', () => {
        state.query = studySearch.value;
        studySearchClear.hidden = !state.query;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            renderCourseList();
        }, 120);
    });

    studySearchClear.addEventListener('click', () => {
        clearTimeout(searchTimer);
        state.query = '';
        studySearch.value = '';
        studySearchClear.hidden = true;
        studySearch.focus();
        renderCourseList();
    });

    studyReset.addEventListener('click', () => {
        state.category = '全部';
        state.query = '';
        studySearch.value = '';
        studySearchClear.hidden = true;
        renderFilters();
        renderCourseList();
    });

    async function initStudySpace() {
        try {
            const response = await fetch('/assets/study/courses.json');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            state.courses = Array.isArray(data.courses) ? data.courses : [];

            if (data.notice) {
                studyNotice.textContent = data.notice;
                studyNotice.hidden = false;
            } else {
                studyNotice.hidden = true;
            }

            renderFilters();
            renderCourseList();
        } catch {
            studyMetrics.textContent = '课程目录加载失败';
            studyEmpty.hidden = false;
            studyEmptyText.textContent = '无法加载课程数据（assets/study/courses.json），请检查文件路径或刷新重试。';
            studyReset.hidden = false;
            studyReset.textContent = '重新加载';
            studyReset.onclick = () => {
                studyReset.textContent = '查看全部课程';
                initStudySpace();
            };
        }
    }

    initStudySpace();
}

/* ===========================
   按钮 3D 方向倾斜、Hero 轻微视差与滚动入场
   =========================== */
const canAnimate = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
const canHover = window.matchMedia('(hover: hover)').matches;

if (canAnimate && canHover) {
    const TILT_SELECTOR = [
        '.article-btn',
        '.hobby-item',
        '.game-btn',
        '.email-btn',
        '.copy-email-btn',
        '.theme-toggle',
        '.course-open-btn',
        '.course-quick-review-btn',
        '.detail-back-btn',
        '.file-item',
        '.file-download-btn',
        '.lecture-item',
        '.study-reset-btn'
    ].join(',');

    let currentTiltEl = null;

    const resetTilt = el => {
        if (!el) return;
        el.classList.remove('is-tilting');
        el.style.removeProperty('--rx');
        el.style.removeProperty('--ry');
        el.style.removeProperty('--glare');
    };

    document.addEventListener('pointermove', event => {
        const target = event.target instanceof Element ? event.target.closest(TILT_SELECTOR) : null;
        if (currentTiltEl && currentTiltEl !== target) {
            resetTilt(currentTiltEl);
        }
        currentTiltEl = target;
        if (!target) return;

        const rect = target.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;

        const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));

        // 鼠标压向哪一侧，该侧轻微下倾（物理按压直觉）；宽按钮自动收敛左右倾角保持克制
        const maxX = Math.min(6, Math.max(3, 220 / Math.max(rect.height, 40)));
        const maxY = Math.min(6, Math.max(2.2, 680 / Math.max(rect.width, 120)));
        const rx = (0.5 - py) * 2 * maxX;
        const ry = (px - 0.5) * 2 * maxY;

        target.classList.add('is-tilting');
        target.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        target.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
        target.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        target.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
        target.style.setProperty('--glare', '1');
    });

    document.addEventListener('pointerleave', () => {
        resetTilt(currentTiltEl);
        currentTiltEl = null;
    });

    window.addEventListener('blur', () => {
        resetTilt(currentTiltEl);
        currentTiltEl = null;
    });

    // Hero 狐狸主图微视差
    const heroHeader = document.querySelector('.header');
    if (heroHeader) {
        heroHeader.addEventListener('pointermove', event => {
            const rect = heroHeader.getBoundingClientRect();
            const nx = (event.clientX - rect.left) / rect.width - 0.5;
            const ny = (event.clientY - rect.top) / rect.height - 0.5;
            heroHeader.style.setProperty('--hero-px', `${(-nx * 10).toFixed(2)}px`);
            heroHeader.style.setProperty('--hero-py', `${(-ny * 8).toFixed(2)}px`);
        });
        heroHeader.addEventListener('pointerleave', () => {
            heroHeader.style.setProperty('--hero-px', '0px');
            heroHeader.style.setProperty('--hero-py', '0px');
        });
    }
}

if (canAnimate && 'IntersectionObserver' in window) {
    const cards = Array.from(document.querySelectorAll('main .card'));
    const revealObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.remove('will-reveal');
            entry.target.classList.add('is-revealed');
            revealObserver.unobserve(entry.target);
        }
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });

    for (const card of cards) {
        const rect = card.getBoundingClientRect();
        if (rect.top > window.innerHeight * 0.92) {
            card.classList.add('will-reveal');
            revealObserver.observe(card);
        }
    }
}
