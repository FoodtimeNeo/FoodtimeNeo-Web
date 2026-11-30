import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISH_IMAGES,
  CANTEEN_IMAGE_OVERRIDES,
  getDishCoverImage,
  getCanteenCoverImage,
  getDishDisplayPrice,
  getCleanCanteenChips,
  getCleanDishIntro,
} from './homeVisuals.js';

describe('homeVisuals utility', () => {
  it('正确解析已有菜品封面或按 ID 稳定返回默认插画', () => {
    expect(getDishCoverImage({ coverImageUrl: '/custom/dish.png' })).toBe(
      '/custom/dish.png',
    );

    const fallback1 = getDishCoverImage({ id: 'dish-101', name: '美味拌饭' });
    const fallback2 = getDishCoverImage({ id: 'dish-101', name: '美味拌饭' });
    expect(fallback1).toBe(fallback2);
    expect(DEFAULT_DISH_IMAGES).toContain(fallback1);
  });

  it('优先展示后端真实食堂封面，无封面时按对应建筑回退且不串图', () => {
    const withRemote = {
      name: '明湖餐厅3楼',
      coverImageUrl: '/api/v1/media/minghu-3f',
    };
    expect(getCanteenCoverImage(withRemote)).toBe('/api/v1/media/minghu-3f');

    const minghu1 = getCanteenCoverImage({ name: '明湖餐厅1楼' });
    const minghu2 = getCanteenCoverImage({ name: '明湖餐厅2楼' });
    const minghu3 = getCanteenCoverImage({ name: '明湖餐厅3楼' });
    const xuehuo1 = getCanteenCoverImage({ name: '学活一楼' });
    const xuesi = getCanteenCoverImage({ name: '学四食堂' });
    const liuyuan = getCanteenCoverImage({ name: '留园食堂' });
    const dongqu = getCanteenCoverImage({ name: '东区学生餐厅' });
    const xueyuan = getCanteenCoverImage({ name: '学苑餐厅' });

    expect(minghu1).toBe(CANTEEN_IMAGE_OVERRIDES['明湖餐厅1楼']);
    expect(minghu2).toBe(minghu1);
    expect(minghu3).toBe(minghu1);
    expect(
      new Set([minghu1, xuehuo1, xuesi, liuyuan, dongqu, xueyuan]).size,
    ).toBe(6);
  });

  it('返回合理菜品展示价格', () => {
    expect(getDishDisplayPrice({ price: 18.5 })).toBe('18.5');
    expect(getDishDisplayPrice({ avgPrice: 14 })).toBe('14.0');
    expect(getDishDisplayPrice({})).toMatch(/^\d+\.\d$/);
  });

  it('生成真实的食堂业务标签并排除千篇一律的无效文案', () => {
    const chips = getCleanCanteenChips({
      name: '明湖餐厅2楼',
      rating: 4.8,
      stallCount: 11,
      avgPrice: 16,
    });
    expect(chips).toContain('超高口碑');
    expect(chips).toContain('2层');
    expect(chips).toContain('11个档口');
    expect(chips).toContain('¥16/人');
    expect(chips).not.toContain('校园招牌');
    expect(chips).not.toContain('打卡推荐');

    const zeroStallChips = getCleanCanteenChips({
      name: '留园食堂',
      stallCount: 0,
    });
    expect(zeroStallChips).toContain('0个档口');
  });

  it('清洗菜品文案并过滤“发现更多菜品”', () => {
    expect(getCleanDishIntro('发现更多菜品')).toBe('');
    expect(getCleanDishIntro('口碑不错')).toBe('口碑不错');
    expect(getCleanDishIntro('')).toBe('');
    expect(getCleanDishIntro(null)).toBe('');
  });
});
