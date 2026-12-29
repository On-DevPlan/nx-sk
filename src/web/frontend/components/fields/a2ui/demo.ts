// a2ui 字段的示例 surface：一张「发布前确认单」，把官方 basic catalog 的常用组件都摆出来
// （Text / Divider / Card / Column / Row / TextField / ChoicePicker / Slider /
//  DateTimeInput / CheckBox / Button(action) / Tabs / List）。
// 空态点「载入示例 A2UI」即写入这份值并打开 Peek。
import type { A2uiDoc } from '../../../../../shared/fields/types.ts';
import { A2UI_SCHEMA } from '../../../../../shared/fields/a2ui/index.ts';

export const DEMO_A2UI: A2uiDoc = {
  v: 1,
  schema: A2UI_SCHEMA,
  title: 'A2UI 示例 · 发布确认单',
  summary: '用官方 basic catalog 拼的一张可交互确认单：输入框、选项、滑杆、日期、勾选与 action 回执。',
  surfaceId: 'release-review',
  components: [
    { id: 'root', component: 'Column', children: ['hero', 'hr1', 'formCard', 'tips'] },
    {
      id: 'hero', component: 'Text', variant: 'body',
      text: '## 发布前确认 · 支付重构 v2\n这是一份 **A2UI surface**：组件全部来自官方 `basic` catalog，改动会写回数据模型。',
    },
    { id: 'hr1', component: 'Divider', axis: 'horizontal' },
    { id: 'formCard', component: 'Card', child: 'form' },
    {
      id: 'form', component: 'Column',
      children: ['ownerField', 'envPicker', 'featurePicker', 'rolloutSlider', 'atInput', 'ackCheck', 'actions'],
    },
    { id: 'ownerField', component: 'TextField', label: '发布负责人', value: { '@path': '/owner' }, placeholder: '填名字' },
    {
      id: 'envPicker', component: 'ChoicePicker', label: '发布环境', variant: 'mutuallyExclusive', displayStyle: 'chips',
      options: [
        { label: '预发', value: 'staging' },
        { label: '灰度', value: 'canary' },
        { label: '生产', value: 'prod' },
      ],
      value: { '@path': '/env' },
    },
    {
      id: 'featurePicker', component: 'ChoicePicker', label: '本次包含', variant: 'multipleSelection', displayStyle: 'checkbox',
      options: [
        { label: '支付重试', value: 'retry' },
        { label: '分账拆分', value: 'split' },
        { label: '账单对账', value: 'recon' },
      ],
      value: { '@path': '/features' },
    },
    { id: 'rolloutSlider', component: 'Slider', label: '灰度比例 %', min: 0, max: 100, steps: 10, value: { '@path': '/rollout' } },
    { id: 'atInput', component: 'DateTimeInput', label: '计划日期', value: { '@path': '/at' }, enableDate: true, enableTime: false },
    { id: 'ackCheck', component: 'CheckBox', label: '我已核对回滚脚本与值班表', value: { '@path': '/acked' } },
    { id: 'actions', component: 'Row', justify: 'end', children: ['resetBtn', 'submitBtn'] },
    {
      id: 'resetBtn', component: 'Button', variant: 'borderless', child: 'resetLabel',
      action: { event: { name: 'reset' } },
    },
    { id: 'resetLabel', component: 'Text', text: '重置' },
    {
      id: 'submitBtn', component: 'Button', variant: 'primary', child: 'submitLabel',
      action: {
        event: {
          name: 'submit',
          context: {
            owner: { '@path': '/owner' },
            env: { '@path': '/env' },
            rollout: { '@path': '/rollout' },
            acked: { '@path': '/acked' },
          },
        },
      },
    },
    { id: 'submitLabel', component: 'Text', text: '提交发布确认' },
    {
      id: 'tips', component: 'Tabs',
      tabs: [
        { title: '值班', child: 'oncallList' },
        { title: '回滚', child: 'rollbackList' },
      ],
    },
    { id: 'oncallList', component: 'List', direction: 'vertical', children: ['oncall1', 'oncall2'] },
    { id: 'oncall1', component: 'Text', text: '18:00–22:00 · 值班 A（主）· 电话 8001' },
    { id: 'oncall2', component: 'Text', text: '22:00–02:00 · 值班 B（备）· 电话 8002' },
    { id: 'rollbackList', component: 'List', direction: 'vertical', children: ['rollback1', 'rollback2'] },
    { id: 'rollback1', component: 'Text', text: '1. 控制台切回上一版镜像（`pay-v1.9`）' },
    { id: 'rollback2', component: 'Text', text: '2. 关闭新开关 `pay.split.enabled`，观察 5 分钟对账指标' },
  ],
  dataModel: {
    owner: '陈墨',
    env: ['staging'],
    features: ['retry', 'split'],
    rollout: 20,
    at: '2026-12-30',
    acked: false,
  },
};
