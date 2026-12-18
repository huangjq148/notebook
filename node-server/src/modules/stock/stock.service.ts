import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { Stock, StockStatus } from './stock.entity';

@Injectable()
export class StockService {
  constructor(
    @InjectRepository(Stock)
    private readonly stockRepository: Repository<Stock>,
  ) {}

  async statistics(query: { name: string }): Promise<StockStatus> {
    const result = (await this.stockRepository
      .createQueryBuilder('t')
      .select([
        'COALESCE(SUM(notebook_number(t.buyPrice) * t.number), 0) AS "buyMoney"',
        'COALESCE(SUM(notebook_number(t.sellPrice) * t.number), 0) AS "sellMoney"',
      ])
      .where({ name: ILike(`%${query.name ?? ''}%`) })
      .getRawOne<Record<keyof StockStatus, string>>()) || {
      buyMoney: 0,
      sellMoney: 0,
    };
    return {
      buyMoney: Number(result.buyMoney),
      sellMoney: Number(result.sellMoney),
    };
  }

  async queryPage(query: {
    name: string;
    current: number;
    pageSize: number;
  }): Promise<[Stock[], number]> {
    const queryResult = await this.stockRepository.findAndCount({
      where: { name: ILike(`%${query.name ?? ''}%`) },
      skip: (query.current - 1) * query.pageSize,
      take: query.pageSize,
    });
    return queryResult;
  }

  async findOne(id: number): Promise<Stock | null> {
    const queryResult = await this.stockRepository.findOne({ where: { id } });
    return queryResult;
  }

  async create(stock: Partial<Stock>): Promise<Stock> {
    const newStock = this.stockRepository.create(stock);
    return await this.stockRepository.save(newStock);
  }

  async update(id: number, stock: Partial<Stock>): Promise<Stock | null> {
    await this.stockRepository.update(id, stock);
    return this.stockRepository.findOne({ where: { id } });
  }

  async remove(id: number): Promise<number> {
    const result = await this.stockRepository.delete(id);
    return result?.affected ?? 0;
  }
}
