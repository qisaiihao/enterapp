import { shallowRef } from 'vue';
import { getActiveAccountId } from '@/utils/app-state.js';
import { advanceGuide, guideStage, showGuideReplayHint } from '@/utils/guideProgress.js';
import { getNativeTabBar } from '@/utils/tabBarCompatibility.js';

const routes = ['/pages/index/index', '/pages/poem-square/poem-square', '/pages/activity/activity', '/pages/profile/profile'];
const steps = [
    { page: 1, title: '原创', target: '.guide-poem', text: '欢迎来回车键。这里是大家自己写的诗。轻点诗卡读全诗，长按进详情。' },
    { page: 1, title: '筛选诗歌', target: '.poem-filter-panel', menu: 'filter', text: '选「自己的诗」回看你的原创，也可以「只看关注」，或试试「随机刷新」。' },
    { page: 1, title: '读诗', target: '.guide-reading', action: '读诗', text: '也有人把自己喜欢的诗带来了。点「读诗」，我带你去找诗人。' },
    { page: 1, title: '按诗人读', target: '.poet-avatar-bar-wrapper', text: '左右滑一滑，点头像就能读这位诗人的作品。想换回来，点「全部」。' },
    { page: 1, title: '分享诗歌', target: 'topBar:.top-left', wide: 'customTabBar:.tab-bar-action-btn--compose', text: '从这儿进去，默认分享别人的诗，记得填上原作者。写自己的诗，从「原创」进去。' },
    { page: 1, title: '广场', to: 0, text: '走，去广场看看大家在聊什么。' },
    { page: 0, title: '关注和讨论', target: 'pageTabs:.tabs-list', text: '想知道关注的人最近发了什么，就来「关注」。想聊几句，去「讨论」看看。' },
    { page: 0, title: '搜索和消息', target: 'pageTabs/topBar:.top-right', wide: 'customTabBar:.tab-bar-rail-bottom', text: '找帖子用放大镜。谁给你点了赞、留了评论，点旁边的消息就知道了。' },
    { page: 0, title: '活动', to: 2, text: '想找个题目写写？去「活动」逛逛。' },
    { page: 2, title: '周刊和诗社', target: 'categories:.activity-category-bar', text: '「周刊」里有精选的诗。想认识校园里写诗的人，可以去「高校诗社」。' },
    { page: 2, title: '近期活动', target: '.activity-list', text: '看中哪场活动，点海报就能看详情和参与方式。' },
    { page: 2, title: '我', to: 3, text: '走，去看看你自己的地方。' },
    { page: 3, title: '作品集与收藏', target: '.tab-navigation', text: '写过的内容在这里。自己的诗可以编进作品集，喜欢的作品可以收进收藏夹。' },
    { page: 3, title: '个人菜单', target: 'guideMenu:.guide-menu-item', menu: 'profile', group: true, text: '没写完的，存好后去「草稿箱」找。想拿图片拼一首诗，试试「拼贴诗」。' },
    { page: 3, title: '回到诗歌', to: 1, text: '回到「诗歌」，我指给你看从哪儿动笔。' },
    { page: 1, title: '轮到你了', target: 'topBar:.top-left', wide: 'customTabBar:.tab-bar-action-btn--compose', action: '去写诗', secondary: '先看原创', text: '点这里就能写自己的诗。我带了一首小诗，要不要拿它试试？' }
];
const tour = shallowRef(null);

function moveTo(index, automatic) {
    tour.value = { index, automatic, owner: getActiveAccountId() };
}

export function replayCommunity() {
    moveTo(0, false);
    uni.switchTab({ url: routes[1], fail: () => { tour.value = null; } });
}

export default {
    data() {
        return { guidePage: -1 };
    },
    computed: {
        communityStep() {
            const current = tour.value;
            if (!current || current.owner !== getActiveAccountId()) return null;
            const step = steps[current.index];
            if (step.page !== this.guidePage) return null;
            const tab = step.to !== undefined;
            let target = this.hasLeftNavRail && step.wide ? step.wide : step.target;
            if (tab) target = 'customTabBar:.guide-tab-' + step.to;
            if (step.menu === 'profile' && this.isSplitDetailLayout) target = 'guideInline:.sidebar-inline-panel';
            const text = current.index === 0 && !this.postList?.length
                ? '欢迎来回车键。这里是大家自己写的诗。以后看到诗卡，轻点读全诗，长按进详情。' : step.text;
            if (current.index === 0 && !this.postList?.length) target = '.poem-mode-tabs';
            return { ...step, target, text, action: tab ? step.title : step.action,
                count: steps.length, index: current.index, section: '逛社区' };
        }
    },
    watch: {
        communityStep(step, previous) {
            if (previous?.menu === 'filter' || step?.menu === 'filter') this.showPoemFilterPanel = step?.menu === 'filter';
            if (previous?.menu === 'profile' || step?.menu === 'profile') {
                if (this.isSplitDetailLayout) this.isInlineMenuExpanded = step?.menu === 'profile';
                else this.isSidebarOpen = step?.menu === 'profile';
            }
            if (step && step.page === 1 && (step.index === 0 || step.secondary) && step.index !== previous?.index) {
                this.setPoemMode('original');
                uni.pageScrollTo({ scrollTop: 0, duration: 0 });
            }
            // #ifdef MP-WEIXIN
            getNativeTabBar(this)?.setData({ guideTarget: step ? (step.to ?? -1) : null });
            // #endif
        }
    },
    onShow() {
        const pages = getCurrentPages();
        this.enterGuidePage(routes.indexOf('/' + pages[pages.length - 1].route));
    },
    onHide() {
        this.guidePage = -1;
    },
    methods: {
        async enterGuidePage(page) {
            this.guidePage = page;
            const current = tour.value;
            if (current && current.owner !== getActiveAccountId()) tour.value = null;
            if (tour.value) {
                const step = steps[current.index];
                if (step.to === page) moveTo(current.index + 1, current.automatic);
                else if (step.page !== page) tour.value = null;
                return;
            }
            if (page !== 1 || guideStage() !== 'community') return;
            if (await advanceGuide('start') && this.guidePage === 1 && !tour.value) moveTo(0, true);
        },
        advanceCommunity() {
            const step = this.communityStep;
            if (!step) return;
            if (step.to !== undefined) {
                uni.switchTab({ url: routes[step.to] });
                return;
            }
            if (step.secondary) {
                tour.value = null;
                uni.navigateTo({ url: '/pages-publish/add/add?practice=1' });
                return;
            }
            if (step.action) this.setPoemMode('reading');
            let next = step.index + 1;
            if (steps[next]?.target === '.activity-list' && !this.activities?.length) next++;
            moveTo(next, tour.value.automatic);
        },
        dismissCommunity(later = false) {
            if (later && tour.value?.automatic) advanceGuide('later');
            tour.value = null;
            if (!later) showGuideReplayHint();
        }
    }
};
