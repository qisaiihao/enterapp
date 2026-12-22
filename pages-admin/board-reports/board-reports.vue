<template>
  <view class="review" :style="appThemeVars" :data-app-theme="appThemeMode">
    <view class="tabs">
      <text v-for="tab in tabs" :key="tab.key" :class="{ active: tab.key === mode }" @tap="switchTab(tab.key)">{{ tab.title }}</text>
    </view>
    <view v-for="item in items" :key="item._id" class="item">
      <view class="meta">{{ item.date }} · {{ mode === 'bans' ? '已暂停贴纸条' : item.reason }}</view>
      <template v-if="mode === 'reports'">
        <view v-if="item.note">
          <view class="author">{{ item.note.authorName }} · {{ item.ownerId ? '个人板' : '公共大板' }}</view>
          <text class="body">{{ item.note.text }}</text>
        </view>
        <text v-else>纸条已失效</text>
        <view class="actions">
          <text @tap="handle(item, 'dismiss')">不处理</text>
          <text v-if="item.note" class="danger" @tap="handle(item, 'remove')">删除</text>
          <text v-if="item.note" class="danger" @tap="handle(item, 'ban')">删除并禁贴</text>
        </view>
      </template>
      <view v-else class="actions">
        <text class="author">{{ item.authorName }}</text>
        <text @tap="handle(item, 'unban')">恢复权限</text>
      </view>
    </view>
    <view class="meta footer" @tap="load">
      {{ error || (busy ? '加载中…' : !items.length ? (mode === 'bans' ? '暂无禁贴账号' : '暂无待处理的举报') : more ? '加载更多' : '没有更多了') }}
    </view>
  </view>
  <app-overlay-host />
</template>

<script>
import { boardRequest, noteDate } from '@/api-cache/board.js'

export default {
  data() {
    return {
      tabs: [{ key: 'reports', title: '纸条举报' }, { key: 'bans', title: '禁贴账号' }],
      mode: 'reports', items: [], busy: false, error: '', more: true
    }
  },
  onShow() { this.switchTab(this.mode) },
  onHide() { this.epoch = null; this.items = []; this.busy = false },
  onReachBottom() { this.load() },
  methods: {
    switchTab(mode) {
      if (this.busy) return
      this.mode = mode
      this.items = []
      this.more = true
      this.load()
    },
    async load() {
      if (!this.more || this.busy) return
      const epoch = this.epoch = {}
      this.busy = true
      this.error = ''
      try {
        const result = await boardRequest(this.mode, { skip: this.items.length }, this)
        if (epoch !== this.epoch) return
        this.items.push(...result.items.map(item => ({ ...item, date: noteDate(item.createdAt) })))
        this.more = result.hasMore
      } catch (e) { this.error = e.message + '，点此重试' }
      finally { if (epoch === this.epoch) this.busy = false }
    },
    handle(item, decision) {
      if (this.busy) return
      const descriptions = {
        dismiss: '关闭这条举报，保留纸条。', remove: '从板面和留言簿永久删除这张纸条。',
        ban: '永久删除这张纸条，并暂停作者在所有留言板贴纸条。其他功能不受影响。',
        unban: '恢复该账号在所有留言板贴纸条的权限。'
      }
      uni.showModal({ title: '确认处理', content: descriptions[decision], success: async res => {
        if (!res.confirm) return
        this.busy = true
        try {
          if (decision === 'unban') await boardRequest('unban', { authorId: item._id }, this)
          else await boardRequest('moderate', { decision, noteId: item._id, ownerId: item.ownerId }, this)
          this.items = this.items.filter(row => row._id !== item._id)
          if (this.more && !this.items.length) { this.busy = false; await this.load() }
        } catch (e) { uni.showToast({ title: e.message, icon: 'none' }) }
        finally { this.busy = false }
      } })
    }
  }
}
</script>

<style scoped>
.review { min-height:100vh; padding:0 18px; background:var(--app-page-bg,#fff); color:var(--app-primary-text,#26231d); }
.tabs,.actions { display:flex; align-items:center; gap:16px; padding:14px 0; font-size:14px; }
.tabs { gap:24px; font-size:16px; }
.active,.author { font-weight:bold; }
.item { border-bottom:1px solid var(--app-border-color,#ddd); padding-top:14px; }
.meta { color:var(--app-secondary-text,#777); font-size:13px; margin-bottom:12px; }
.body { display:block; white-space:pre-wrap; word-break:break-all; padding:14px; margin:12px 0; background:#fff1c4; color:#312815; }
.danger { color:#bd4737; }
.footer { text-align:center; padding:30px 0; }
</style>
