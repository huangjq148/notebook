import { useEffect, useRef, useState, type SetStateAction } from 'react';
import { TablePaginationConfig } from 'antd/es/table';
import { pickBy } from 'lodash-es';

type Pagination = TablePaginationConfig;
type QueryParams = Record<string, unknown> & {
  current?: number;
  pageSize?: number;
};

export type PagedResult<T> = {
  content?: T[];
  total?: number;
};

export type UseTableRequest<T> = (params: QueryParams) => Promise<PagedResult<T>>;

export default <T extends Record<string, any> = Record<string, any>>(props: {
  request: UseTableRequest<T>;
  conditions: Record<string, unknown>;
  defaultPageSize?: number;
}) => {
  const { request, conditions, defaultPageSize = 10 } = props;
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pagination, setPagination] = useState<Pagination>({
    pageSize: defaultPageSize,
    current: 1,
    total: 0,
    showSizeChanger: true,
  });
  const [dataSource, setDataSource] = useState<T[]>([] as T[]);
  const [resolvedTotal, setResolvedTotal] = useState<{ conditions: typeof conditions; total: number }>();
  const requestSeqRef = useRef(0);

  const loadData = async (params?: Record<string, unknown>) => {
    const { current, pageSize } = pagination;
    const requestSeq = requestSeqRef.current + 1;
    requestSeqRef.current = requestSeq;
    setLoading(true);
    setFailed(false);

    try {
      const result = (await request({
        ...pickBy({ ...conditions, ...(params ?? {}) }),
        current,
        pageSize,
      })) ?? {};

      if (requestSeq !== requestSeqRef.current) {
        return;
      }

      setDataSource(Array.isArray(result.content) ? result.content : []);
      if (typeof result.total === 'number') setResolvedTotal({ conditions, total: result.total });
      setPagination((val) => ({
        ...val,
        total: typeof result.total === 'number' ? result.total : (val.total ?? 0),
      }));
    } catch {
      // Keep the last table data for callers that allow stale rows after an error.
      if (requestSeq === requestSeqRef.current) setFailed(true);
    } finally {
      if (requestSeq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const searchForm = () => {
    if (pagination.current !== 1) {
      setPagination((val) => ({
        ...val,
        current: 1,
      }));
    } else {
      loadData();
    }
  };

  const handlePageChange = (newPagination: SetStateAction<Pagination>) => {
    setPagination(newPagination);
  };

  useEffect(() => {
    loadData();
    return () => {
      requestSeqRef.current += 1;
    };
  }, [pagination.current, pagination.pageSize, conditions]);

  return {
    dataSource,
    loading,
    failed,
    filteredTotal: resolvedTotal?.conditions === conditions ? resolvedTotal.total : undefined,
    searchForm,
    pagination,
    handlePageChange,
    tableOptions: {
      dataSource,
      loading,
      pagination,
      onChange: handlePageChange,
    },
  };
};
