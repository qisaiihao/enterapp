<template>
    <!-- 标签选择器弹窗 -->
    <AppMotion :visible="show" ref="tagMotion" placement="sheet" @dismiss="$emit('close')" mask-class="tag-selector-mask" :mask-dark="isDark" close-on-mask>
        <view class="tag-selector app-motion-panel" @tap.stop>
            <!-- 已选标签显示区域 -->
            <view v-if="selectedTags.length > 0" class="selected-tags-section">
                <view class="selected-tags-title">已选标签：</view>
                <view class="selected-tags-list">
                    <view 
                        class="selected-tag" 
                        v-for="(tag, index) in selectedTags" 
                        :key="index"
                        @tap.stop="onRemoveTag(tag)"
                    >
                        {{ tag }}
                        <text class="remove-icon">×</text>
                    </view>
                </view>
            </view>

            <!-- 分类选择器 -->
            <view class="category-selector">
                <scroll-view class="category-scroll" :scroll-x="true" :show-scrollbar="false" @touchmove.stop>
                    <view class="category-list">
                        <view
                            :class="'category-item ' + (currentCategoryIndex === index ? 'active' : '')"
                            @tap.stop="onSwitchCategory(index)"
                            v-for="(item, index) in tagCategories"
                            :key="index"
                        >
                            <text class="category-name">{{ item.name }}</text>
                        </view>
                    </view>
                </scroll-view>
            </view>

            <!-- 当前分类的标签 -->
            <view
                class="current-category-tags"
                :class="{ 'template-tags': isFillable }"
                :key="currentCategoryIndex"
                @touchmove.stop
            >
                <view
                    class="preset-tag"
                    :class="{ selected: !isFillable && selectedTags.includes(item), 'active-template': item === activeTemplate }"
                    @tap.stop="onSelectTag(item)"
                    v-for="item in currentCategoryTags"
                    :key="item"
                >
                    {{ item }}
                </view>
            </view>

            <!-- H5 的 input 事件有节流，失焦时同步最终值，避免快速点击添加时漏字。 -->
            <view class="custom-tag-input">
                <view v-if="activeTemplate" class="template-fields" :key="activeTemplate">
                    <template v-for="(part, index) in templateParts" :key="index">
                        <text v-if="part" class="fixed-text">{{ part }}</text>
                        <input
                            v-if="index < blankValues.length"
                            v-model="blankValues[index]"
                            @blur="blankValues[index] = $event.detail.value"
                            :focus="index === 0"
                            :aria-label="'第' + (index + 1) + '空'"
                            placeholder="填写"
                            maxlength="10"
                            @tap.stop
                        />
                    </template>
                </view>
                <input
                    v-else
                    :key="customInputKey"
                    placeholder="输入自定义标签"
                    :value="customTag"
                    @input="onCustomTagInput"
                    @blur="customTag = $event.detail.value"
                    @tap.stop
                    maxlength="10"
                />
                <button size="mini" @tap.stop="onAddCustomTag">添加</button>
            </view>

            <!-- 匹配的标签推荐 -->
            <view v-if="!activeTemplate && showMatchedTags && matchedTags.length > 0" class="matched-tags">
                <view class="matched-tags-title">推荐标签：</view>
                <view class="matched-tags-list">
                    <view 
                        class="matched-tag" 
                        @tap.stop="addTag(item)"
                        v-for="(item, index) in matchedTags" 
                        :key="index"
                    >
                        {{ item }}
                    </view>
                </view>
            </view>
        </view>
    </AppMotion>
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';

export default {
    components: { AppMotion },
    name: 'TagSelectorModal',
    emits: ['close', 'update'],
    props: {
        show: {
            type: Boolean,
            default: false
        },
        tagCategories: {
            type: Array,
            default: () => []
        },
        selectedTags: {
            type: Array,
            default: () => []
        },
        allExistingTags: {
            type: Array,
            default: () => []
        },
        isDark: {
            type: Boolean,
            default: false
        }
    },
    data() {
        return {
            currentCategoryIndex: 0,
            customTag: '',
            customInputKey: 0,
            activeTemplate: '',
            blankValues: [],
            matchedTags: [],
            showMatchedTags: false
        };
    },
    computed: {
        currentCategoryTags() {
            return this.tagCategories[this.currentCategoryIndex]?.tags || [];
        },
        isFillable() {
            return !!this.tagCategories[this.currentCategoryIndex]?.fillable;
        },
        templateParts() {
            return this.activeTemplate.split('__');
        }
    },
    watch: {
        // 当弹窗关闭时重置部分状态
        show(val) {
            if (!val) this.resetCustomTag();
        }
    },
    methods: {
        // 切换分类
        onSwitchCategory(index) {
            if (index !== this.currentCategoryIndex) this.setTemplate('');
            this.currentCategoryIndex = index;
        },

        setTemplate(template) {
            this.activeTemplate = template;
            this.blankValues = Array(this.templateParts.length - 1).fill('');
        },

        resetCustomTag() {
            // 重建输入框，防止上一次延迟到达的 input 事件回填已添加的文字。
            this.customInputKey++;
            this.customTag = '';
            this.setTemplate('');
            this.matchedTags = [];
            this.showMatchedTags = false;
        },

        // 选择/取消选择标签
        onSelectTag(tag) {
            if (this.isFillable) {
                this.setTemplate(this.activeTemplate === tag ? '' : tag);
                return;
            }
            const tags = [...this.selectedTags];
            const index = tags.indexOf(tag);
            
            if (index > -1) {
                // 取消选择
                tags.splice(index, 1);
            } else {
                // 添加选择
                if (tags.length >= 5) {
                    uni.showToast({ title: '最多选择5个标签', icon: 'none' });
                    return;
                }
                tags.push(tag);
            }
            
            this.$emit('update', tags);
        },

        // 移除已选标签
        onRemoveTag(tag) {
            const tags = this.selectedTags.filter(t => t !== tag);
            this.$emit('update', tags);
        },

        // 自定义标签输入
        onCustomTagInput(e) {
            const inputValue = e.detail.value;
            this.customTag = inputValue;
            this.searchMatchingTags(inputValue);
        },

        // 搜索匹配的标签
        searchMatchingTags(inputValue) {
            if (!inputValue || inputValue.length < 2) {
                this.matchedTags = [];
                this.showMatchedTags = false;
                return;
            }
            
            const matched = this.allExistingTags
                .filter(tag => {
                    const isMatch = tag.toLowerCase().includes(inputValue.toLowerCase());
                    const notSelected = !this.selectedTags.includes(tag);
                    return isMatch && notSelected;
                })
                .slice(0, 5);

            this.matchedTags = matched;
            this.showMatchedTags = matched.length > 0;
        },

        // 推荐标签和输入框共用添加规则
        addTag(tag) {
            if (this.selectedTags.includes(tag)) {
                uni.showToast({ title: '标签已存在', icon: 'none' });
                return;
            }
            if (this.selectedTags.length >= 5) {
                uni.showToast({ title: '最多选择5个标签', icon: 'none' });
                return;
            }
            
            const tags = [...this.selectedTags, tag];
            this.$emit('update', tags);
            this.resetCustomTag();
        },

        // 添加自定义标签
        onAddCustomTag() {
            let tag = this.customTag.trim();
            if (this.activeTemplate) {
                const values = this.blankValues.map(value => value.trim());
                if (values.includes('')) {
                    uni.showToast({ title: '请填完整个标签', icon: 'none' });
                    return;
                }
                tag = this.templateParts.map((part, index) => part + (values[index] || '')).join('');
            }
            if (!tag) {
                uni.showToast({ title: '请输入标签内容', icon: 'none' });
                return;
            }
            if (tag.length > 10) {
                uni.showToast({ title: '标签最多10个字', icon: 'none' });
                return;
            }
            this.addTag(tag);
        }
    }
};
</script>

<style scoped>
/* 标签选择弹层 */


.tag-selector {
    width: 100%;
    background: var(--app-elevated-bg, #fff);
    border-top-left-radius: 24rpx;
    border-top-right-radius: 24rpx;
    padding: 40rpx 20rpx calc(40rpx + env(safe-area-inset-bottom));
    min-height: 20vh;
    max-height: 85vh;
    display: flex;
    flex-direction: column;

    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    box-sizing: border-box;
}

@media screen and (min-width: 600px) {
    .tag-selector {
        max-width: 520px;
        border-radius: 18px;
        padding: 24px 22px;
        max-height: 78vh;
        box-shadow: 0 16px 48px rgba(0, 0, 0, 0.22);
    }
}

/* 已选标签显示区域样式 */
.selected-tags-section {
    margin-bottom: 20rpx;
    padding-bottom: 15rpx;
    border-bottom: 1px solid var(--app-border-color, #eee);
}

.selected-tags-title {
    font-size: 26rpx;
    color: var(--app-secondary-text, #666);
    margin-bottom: 10rpx;
    font-weight: 500;
}

.selected-tags-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8rpx;
}

.selected-tag {
    display: flex;
    align-items: center;
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    padding: 10rpx 18rpx;
    border-radius: 44rpx;
    font-size: 22rpx;
    position: relative;
    transition: all 0.3s ease;
    font-weight: 500;
    box-shadow: none;
    border-color: var(--app-control-accent-bg, #333333);
}

.selected-tag:active {
    background: var(--app-control-accent-bg, #333333);
    transform: none;
    opacity: 0.65;
}

.remove-icon {
    margin-left: 6rpx;
    font-size: 20rpx;
    font-weight: bold;
    opacity: 0.8;
}

/* 分类选择器样式 */
.category-selector {
    margin-bottom: 20rpx;
    border-bottom: 1px solid var(--app-border-color, #eee);
    padding-bottom: 15rpx;
}

.category-scroll {
    width: 100%;
    white-space: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
}

.category-list {
    display: flex;
    gap: 15rpx;
    padding: 10rpx 5rpx;
    min-width: max-content;
}

.category-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 16rpx 20rpx;
    border-radius: 24rpx;
    background: var(--app-control-soft-bg, #f5f6f7);
    transition: all 0.3s ease;
    flex-shrink: 0;
    color: var(--app-link-color, #333333);
}

.category-item.active {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border-radius: 24rpx;
    font-weight: 500;
    box-shadow: none;
    border-color: var(--app-control-accent-bg, #333333);
}

.category-name {
    font-size: 20rpx;
    text-align: center;
    line-height: 1.2;
}

@media screen and (min-width: 600px) {
    .category-list {
        gap: 6px;
    }

    .category-item {
        padding-left: 9px;
        padding-right: 9px;
    }
}

/* 当前分类标签样式 */
.current-category-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 10rpx;
    margin-bottom: 20rpx;
    max-height: 300rpx;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    margin-left: -5rpx;
    margin-right: -5rpx;
}

.template-tags {
    max-height: none;
    min-height: 0;
}

.preset-tag {
    padding: 12rpx 20rpx;
    background: var(--app-control-soft-bg, #f5f6f7);
    border: 1rpx solid var(--app-control-border, #dddddd);
    border-radius: 32rpx;
    font-size: 24rpx;
    color: var(--app-link-color, #333333);
    transition: all 0.3s ease;
}

.preset-tag.active-template {
    border-color: var(--app-control-accent-bg, #333333);
}

.preset-tag.selected {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border-color: var(--app-control-accent-bg, #333333);
    border-radius: 44rpx;
    font-weight: 500;
    box-shadow: none;
}

.custom-tag-input {
    display: flex;
    align-items: center;
    gap: 10rpx;
}

.custom-tag-input input {
    flex: 1;
    height: 72rpx;
    border: none;
    border-radius: 16rpx;
    padding: 0 15rpx;
    font-size: 26rpx;
    background: var(--app-control-soft-bg, #f5f6f7);
    color: var(--app-link-color, #333333);
    min-width: 0;
}

.custom-tag-input button {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border: none;
    border-radius: 44rpx;
    padding: 0 28rpx;
    height: 72rpx;
    font-size: 24rpx;
    flex-shrink: 0;
    font-weight: 500;
    box-shadow: none;
    border-color: var(--app-control-accent-bg, #333333);
    line-height: 72rpx;
}

.template-fields {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12rpx;
}

.fixed-text {
    color: var(--app-link-color, #333333);
    font-size: 26rpx;
    white-space: nowrap;
}

.template-fields input {
    text-align: center;
}

.template-fields input:focus-within {
    box-shadow: inset 0 0 0 1px var(--app-control-border, #ddd);
}

/* 匹配标签推荐样式 */
.matched-tags {
    margin-top: 15rpx;
    padding: 15rpx;
    background: var(--app-subtle-surface-bg, #f8f9fa);
    border-radius: 8rpx;
    border: 1rpx solid var(--app-control-border, #dddddd);
}

.matched-tags-title {
    font-size: 24rpx;
    color: var(--app-secondary-text, #666);
    margin-bottom: 10rpx;
}

.matched-tags-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8rpx;
    max-height: 200rpx;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
}

.matched-tag {
    background: var(--app-control-soft-bg, #f5f6f7);
    color: var(--app-link-color, #333333);
    padding: 10rpx 18rpx;
    border-radius: 32rpx;
    font-size: 22rpx;
    border: 1rpx solid var(--app-control-border, #dddddd);
    transition: all 0.2s ease;
}

.matched-tag:active {
    background: var(--app-control-soft-bg, #f5f6f7);
    transform: none;
    opacity: 0.65;
}


.category-item:active, .preset-tag:active, .custom-tag-input button:active { opacity: 0.65; }
.custom-tag-input button::after { border: none; }
.category-name { color: inherit; }

</style>
