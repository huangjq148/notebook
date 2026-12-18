import {
  EntitySubscriberInterface,
  EventSubscriber,
  InsertEvent,
  UpdateEvent,
} from 'typeorm';

const timestamp = () => new Date().toLocaleString('sv-SE', { hour12: false });

@EventSubscriber()
export class AuditTimeSubscriber implements EntitySubscriberInterface {
  beforeInsert({ entity, metadata }: InsertEvent<ObjectLiteral>) {
    const now = timestamp();
    if (metadata.findColumnWithPropertyName('createTime')) {
      entity.createTime ??= now;
    }
    if (metadata.findColumnWithPropertyName('updateTime')) {
      entity.updateTime ??= now;
    }
  }

  beforeUpdate({ entity, metadata }: UpdateEvent<ObjectLiteral>) {
    if (entity && metadata.findColumnWithPropertyName('updateTime')) {
      entity.updateTime = timestamp();
    }
  }
}

type ObjectLiteral = Record<string, unknown>;
