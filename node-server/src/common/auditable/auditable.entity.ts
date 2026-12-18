// entities/base.entity.ts
import { PrimaryGeneratedColumn, Column } from 'typeorm';

export abstract class AuditableEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ nullable: true })
  createUser: number;

  @Column({ nullable: true, default: 0 })
  updateUser: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  createTime: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  updateTime: string;
}
