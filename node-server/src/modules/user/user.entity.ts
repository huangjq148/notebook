import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('t_user')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 10, nullable: true })
  realname: string;

  @Column({ length: 5, nullable: true })
  sex: string;

  @Column({ nullable: true })
  createUser: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  createTime: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  updateTime: string;
}
