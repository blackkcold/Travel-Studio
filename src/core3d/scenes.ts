export const presets = [
  ['theatre','落日剧场','把前景和群山分成错落的纸景'],
  ['globe','初雪水晶球','让照片落进玻璃球里的第一场雪'],
  ['tide','镜湖暮色','用水面和晚霞延伸原来的风景'],
  ['fan','金箔折扇','沿扇骨铺开一幅青绿山水'],
  ['atlas','地形手记','用等高线和罗盘讲述旅途'],
  ['filmstrip','弧光底片','让银盐画面沿着胶卷弯曲'],
  ['cathedral','玫瑰花窗','把照片切成透亮的彩色玻璃'],
  ['voxel','积木山谷','用阶梯方块搭起一座小世界'],
  ['silk','极光长夜','让流光穿过远处的天际线'],
  ['orbit','星环旅人','把目的地收进一颗带光环的小行星'],
] as const;
export type Preset = typeof presets[number][0];
export type Scene = 'space'|'island'|Preset;
export const labelFor=(scene:Scene)=>scene==='space'?'空间':scene==='island'?'浮岛':presets.find(([id])=>scene===id)![1];
